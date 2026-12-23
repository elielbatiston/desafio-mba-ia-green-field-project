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
import {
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
}

function countParts(sizeBytes: number, partSizeBytes: number): number {
  return Math.ceil(sizeBytes / partSizeBytes);
}

@Injectable()
export class VideoUploadsService {
  private readonly logger = new Logger(VideoUploadsService.name);

  constructor(
    @InjectRepository(Video) private readonly videos: Repository<Video>,
    private readonly videosService: VideosService,
    private readonly channelsService: ChannelsService,
    private readonly storage: StorageService,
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
    const parts = await this.storage.listParts(
      video.storage_key,
      video.upload_id,
    );
    return {
      parts,
      partSizeBytes: video.part_size_bytes,
      partCount: countParts(video.size_bytes, video.part_size_bytes),
      uploadExpiresAt: video.upload_expires_at,
    };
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
