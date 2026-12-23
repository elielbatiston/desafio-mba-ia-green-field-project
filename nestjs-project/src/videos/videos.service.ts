import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  VideoNotFoundException,
  VideoNotReadyException,
} from '../common/exceptions/domain.exception';
import { SIGNED_URL_TTL_SECONDS } from '../storage/storage.constants';
import { type SignedUrl, StorageService } from '../storage/storage.service';
import { Video, VideoProcessingStatus } from './entities/video.entity';

export interface VideoDetails {
  video: Video;
  thumbnailUrl: string | null;
}

@Injectable()
export class VideosService {
  constructor(
    @InjectRepository(Video) private readonly videos: Repository<Video>,
    private readonly storage: StorageService,
  ) {}

  async getDetails(publicId: string, userId: string): Promise<VideoDetails> {
    const video = await this.findOwned(publicId, userId);
    if (!video.thumbnail_key) return { video, thumbnailUrl: null };

    const { url } = await this.storage.signGetUrl(video.thumbnail_key, {
      expiresInSeconds: SIGNED_URL_TTL_SECONDS.THUMBNAIL,
      audience: 'public',
    });
    return { video, thumbnailUrl: url };
  }

  async getPlaybackUrl(publicId: string, userId: string): Promise<SignedUrl> {
    const video = await this.findReady(publicId, userId);
    return this.storage.signGetUrl(video.storage_key, {
      expiresInSeconds: SIGNED_URL_TTL_SECONDS.PLAYBACK,
      audience: 'public',
      // Detected by the processing, which may differ from what was declared
      contentType: video.content_type,
    });
  }

  async getDownloadUrl(publicId: string, userId: string): Promise<SignedUrl> {
    const video = await this.findReady(publicId, userId);
    return this.storage.signGetUrl(video.storage_key, {
      expiresInSeconds: SIGNED_URL_TTL_SECONDS.DOWNLOAD,
      audience: 'public',
      // Without it the storage answers with the type declared on upload
      contentType: video.content_type,
      downloadFilename: video.original_filename,
    });
  }

  /**
   * A video owned by someone else is reported as not found, so that drafts
   * are not revealed.
   */
  async findOwned(
    publicId: string,
    userId: string,
    { withUploadId = false } = {},
  ): Promise<Video> {
    const query = this.videos
      .createQueryBuilder('video')
      .innerJoin('video.channel', 'channel')
      .where('video.public_id = :publicId', { publicId })
      .andWhere('channel.user_id = :userId', { userId });
    if (withUploadId) query.addSelect('video.upload_id');

    const video = await query.getOne();
    if (!video) throw new VideoNotFoundException();
    return video;
  }

  private async findReady(publicId: string, userId: string): Promise<Video> {
    const video = await this.findOwned(publicId, userId);
    if (video.processing_status !== VideoProcessingStatus.READY) {
      throw new VideoNotReadyException();
    }
    return video;
  }
}
