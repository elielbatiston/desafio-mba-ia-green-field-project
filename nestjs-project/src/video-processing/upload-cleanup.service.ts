import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type FindOptionsWhere, LessThan, Repository } from 'typeorm';
import { StorageService } from '../storage/storage.service';
import { Video, VideoProcessingStatus } from '../videos/entities/video.entity';

export const UPLOAD_CLEANUP_BATCH_SIZE = 100;

@Injectable()
export class UploadCleanupService {
  private readonly logger = new Logger(UploadCleanupService.name);

  constructor(
    @InjectRepository(Video) private readonly videos: Repository<Video>,
    private readonly storage: StorageService,
  ) {}

  /** Removes the drafts whose upload did not finish within its window. */
  async removeExpiredUploads(): Promise<void> {
    const expired = {
      processing_status: VideoProcessingStatus.UPLOADING,
      upload_expires_at: LessThan(new Date()),
    };
    let batch: Video[];
    do {
      batch = await this.videos.find({
        select: { id: true, storage_key: true, upload_id: true },
        where: expired,
        order: { upload_expires_at: 'ASC' },
        take: UPLOAD_CLEANUP_BATCH_SIZE,
      });
      for (const video of batch) {
        await this.remove(video, expired);
      }
    } while (batch.length === UPLOAD_CLEANUP_BATCH_SIZE);
  }

  private async remove(
    { id, storage_key, upload_id }: Video,
    expired: FindOptionsWhere<Video>,
  ): Promise<void> {
    // Conditional, so that an upload completed meanwhile is kept. The row goes
    // first: once it is gone, nothing else can complete the upload.
    const { affected } = await this.videos.delete({ ...expired, id });
    if (!affected) return;

    try {
      await this.storage.discardUpload(storage_key, upload_id!);
    } catch (error) {
      // The expiration rule of the bucket removes a multipart left behind, but
      // not an object already assembled
      this.logger.error(
        `Failed to discard the upload of "${storage_key}"`,
        error instanceof Error ? error.stack : error,
      );
    }
  }
}
