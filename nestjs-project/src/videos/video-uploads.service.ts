import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import { Repository } from 'typeorm';
import { ChannelsService } from '../channels/channels.service';
import { isPgUniqueViolationOnColumn } from '../common/database/pg-error.util';
import {
  InvalidUploadPartsException,
  UploadExpiredException,
  UploadNotInProgressException,
} from '../common/exceptions/domain.exception';
import { QUEUES } from '../queue/queue.constants';
import { QueueService } from '../queue/queue.service';
import { UploadNotFoundError } from '../storage/storage.errors';
import {
  type CompletedPart,
  type SignedPartUrls,
  StorageService,
  type UploadedPart,
} from '../storage/storage.service';
import { Video, VideoProcessingStatus } from './entities/video.entity';
import { generatePublicId } from './public-id.util';
import {
  MAX_PUBLIC_ID_ATTEMPTS,
  UPLOAD_PART_SIZE_BYTES,
  UPLOAD_WINDOW_MS,
} from './video-upload.constants';
import { VideosService } from './videos.service';

/** A video still uploading always has an open multipart upload. */
type UploadingVideo = Video & { upload_id: string };

export interface InitiateUploadInput {
  filename: string;
  contentType: string;
  sizeBytes: number;
}

export interface InitiatedUpload {
  video: Video;
  partCount: number;
}

export interface UploadProgress {
  parts: UploadedPart[];
  partSizeBytes: number;
  partCount: number;
  uploadExpiresAt: Date;
  /** Nothing left to send, only the completion is pending. */
  fileAssembled: boolean;
}

function countParts(sizeBytes: number, partSizeBytes: number): number {
  return Math.ceil(sizeBytes / partSizeBytes);
}

/**
 * The client must name exactly what is stored, and it must add up to the file.
 * Every part but the last must have the size agreed when the upload started,
 * even if the storage would take another. That covers the small ones it refuses.
 */
function matchesStoredParts(
  informed: CompletedPart[],
  stored: UploadedPart[],
  { size_bytes, part_size_bytes }: Video,
): boolean {
  const etags = new Map(informed.map((p) => [p.partNumber, p.etag]));
  const lastPartNumber = Math.max(...stored.map((p) => p.partNumber));
  return (
    informed.length === stored.length &&
    stored.every((p) => etags.get(p.partNumber) === p.etag) &&
    stored.every(
      (p) => p.partNumber === lastPartNumber || p.size === part_size_bytes,
    ) &&
    stored.reduce((total, p) => total + p.size, 0) === size_bytes
  );
}

@Injectable()
export class VideoUploadsService {
  private readonly logger = new Logger(VideoUploadsService.name);

  constructor(
    @InjectRepository(Video) private readonly videos: Repository<Video>,
    private readonly videosService: VideosService,
    private readonly channelsService: ChannelsService,
    private readonly storage: StorageService,
    private readonly queue: QueueService,
  ) {}

  async initiate(
    userId: string,
    { filename, contentType, sizeBytes }: InitiateUploadInput,
  ): Promise<InitiatedUpload> {
    const channel = await this.channelsService.findByUserId(userId);
    const id = randomUUID();
    const storageKey = `videos/${id}/original`;
    const uploadId = await this.storage.createMultipartUpload(
      storageKey,
      contentType,
    );

    try {
      const video = await this.insertDraft({
        id,
        channel_id: channel.id,
        original_filename: filename,
        content_type: contentType,
        size_bytes: sizeBytes,
        storage_key: storageKey,
        upload_id: uploadId,
        part_size_bytes: UPLOAD_PART_SIZE_BYTES,
        upload_expires_at: new Date(Date.now() + UPLOAD_WINDOW_MS),
      });
      return {
        video,
        partCount: countParts(video.size_bytes, video.part_size_bytes),
      };
    } catch (error) {
      await this.storage
        .abortMultipartUpload(storageKey, uploadId)
        .catch((abortError: unknown) => {
          // The insert failure is the one worth reporting to the caller
          this.logger.error(
            `Failed to abort the upload of "${storageKey}"`,
            abortError,
          );
        });
      throw error;
    }
  }

  async signParts(
    userId: string,
    publicId: string,
    partNumbers: number[],
  ): Promise<SignedPartUrls> {
    const video = await this.findOpenUpload(userId, publicId);
    const partCount = countParts(video.size_bytes, video.part_size_bytes);
    if (partNumbers.some((n) => n < 1 || n > partCount)) {
      throw new InvalidUploadPartsException();
    }
    return this.storage.signUploadParts(
      video.storage_key,
      video.upload_id,
      partNumbers,
    );
  }

  async listParts(userId: string, publicId: string): Promise<UploadProgress> {
    const video = await this.findOpenUpload(userId, publicId);
    const parts = await this.ifUploadOpen(video, () =>
      this.storage.listParts(video.storage_key, video.upload_id),
    );
    return {
      parts: parts ?? [],
      fileAssembled: parts === null,
      partSizeBytes: video.part_size_bytes,
      partCount: countParts(video.size_bytes, video.part_size_bytes),
      uploadExpiresAt: video.upload_expires_at,
    };
  }

  /**
   * Closes the file in the storage and hands the video over to processing. The
   * status change and the job are committed together.
   */
  async complete(
    userId: string,
    publicId: string,
    parts: CompletedPart[],
  ): Promise<Video> {
    const video = await this.findOpenUpload(userId, publicId);
    await this.assembleObject(video, parts);

    const handedOver = {
      processing_status: VideoProcessingStatus.PROCESSING,
      upload_id: null,
    };

    await this.videos.manager.transaction(async (manager) => {
      // Conditional, so that only one of two concurrent completions publishes
      const { affected } = await manager.update(
        Video,
        { id: video.id, processing_status: VideoProcessingStatus.UPLOADING },
        handedOver,
      );
      if (!affected) throw new UploadNotInProgressException();

      await this.queue.enqueue(
        QUEUES.VIDEO_PROCESSING,
        { video_id: video.id },
        manager,
      );
    });

    return Object.assign(video, handedOver);
  }

  async cancel(userId: string, publicId: string): Promise<void> {
    const video = await this.findUploading(userId, publicId);

    // Conditional, so that a concurrent completion is not undone
    const { affected } = await this.videos.delete({
      id: video.id,
      processing_status: VideoProcessingStatus.UPLOADING,
    });
    if (!affected) throw new UploadNotInProgressException();

    await this.storage.discardUpload(video.storage_key, video.upload_id);
  }

  private async assembleObject(
    video: UploadingVideo,
    parts: CompletedPart[],
  ): Promise<void> {
    const { storage_key, upload_id } = video;
    await this.ifUploadOpen(video, async () => {
      const stored = await this.storage.listParts(storage_key, upload_id);
      if (!matchesStoredParts(parts, stored, video)) {
        throw new InvalidUploadPartsException();
      }
      await this.storage.completeMultipartUpload(storage_key, upload_id, parts);
    });
  }

  /**
   * The storage does not take part in the database transaction, so the upload
   * may already be closed by an earlier attempt that failed to commit. The
   * assembled object is then enough to proceed, and the result is `null`.
   */
  private async ifUploadOpen<T>(
    { storage_key, size_bytes }: UploadingVideo,
    operation: () => Promise<T>,
  ): Promise<T | null> {
    try {
      return await operation();
    } catch (error) {
      if (!(error instanceof UploadNotFoundError)) throw error;
      if ((await this.storage.getObjectSize(storage_key)) !== size_bytes) {
        throw new UploadNotInProgressException();
      }
      return null;
    }
  }

  private async insertDraft(draft: Partial<Video>): Promise<Video> {
    for (let attempt = 1; ; attempt++) {
      const video = this.videos.create({
        ...draft,
        public_id: generatePublicId(),
      });
      try {
        await this.videos.insert(video);
        return video;
      } catch (error) {
        const collided = isPgUniqueViolationOnColumn(error, 'public_id');
        if (!collided || attempt === MAX_PUBLIC_ID_ATTEMPTS) throw error;
      }
    }
  }

  private async findUploading(
    userId: string,
    publicId: string,
  ): Promise<UploadingVideo> {
    const video = await this.videosService.findOwned(publicId, userId, {
      withUploadId: true,
    });
    if (video.processing_status !== VideoProcessingStatus.UPLOADING) {
      throw new UploadNotInProgressException();
    }
    return video as UploadingVideo;
  }

  private async findOpenUpload(
    userId: string,
    publicId: string,
  ): Promise<UploadingVideo> {
    const video = await this.findUploading(userId, publicId);
    if (video.upload_expires_at.getTime() <= Date.now()) {
      throw new UploadExpiredException();
    }
    return video;
  }
}
