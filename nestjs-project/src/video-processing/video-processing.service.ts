import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { VIDEO_PROCESSING_EXPIRE_SECONDS } from '../queue/queue.constants';
import { StorageService } from '../storage/storage.service';
import {
  Video,
  VideoFailureReason,
  VideoProcessingStatus,
} from '../videos/entities/video.entity';
import { isAcceptedFormat } from './accepted-formats';
import {
  type MediaInfo,
  MediaProbeService,
  UnreadableMediaError,
} from './media-probe.service';
import { ThumbnailService } from './thumbnail.service';

export const thumbnailKeyFor = (videoId: string) =>
  `videos/${videoId}/thumbnail.jpg`;

@Injectable()
export class VideoProcessingService {
  private readonly logger = new Logger(VideoProcessingService.name);

  constructor(
    @InjectRepository(Video) private readonly videos: Repository<Video>,
    private readonly storage: StorageService,
    private readonly probe: MediaProbeService,
    private readonly thumbnail: ThumbnailService,
  ) {}

  /**
   * Takes a video from `processing` to `ready`, or to `failed` when its format
   * is not accepted. Does nothing in any other state, so a job may be delivered
   * more than once. Throws when trying again may succeed.
   */
  async process(videoId: string, signal?: AbortSignal): Promise<void> {
    const video = await this.videos.findOneBy({ id: videoId });
    if (video?.processing_status !== VideoProcessingStatus.PROCESSING) return;

    const { url } = await this.storage.signGetUrl(video.storage_key, {
      // As long as a job may run, so the URL outlives the reading of the file
      expiresInSeconds: VIDEO_PROCESSING_EXPIRE_SECONDS,
      audience: 'internal',
    });
    const media = await this.readMedia(url, signal);
    if (!media || !isAcceptedFormat(media)) {
      await this.reject(video);
      return;
    }

    const image = await this.thumbnail.extract(
      url,
      media.durationSeconds,
      signal,
    );
    const thumbnailKey = thumbnailKeyFor(video.id);
    await this.storage.putObject(thumbnailKey, image, 'image/jpeg');

    await this.videos.update(this.stillProcessing(video.id), {
      processing_status: VideoProcessingStatus.READY,
      thumbnail_key: thumbnailKey,
      // What the file is, which may differ from what the client declared
      content_type: `video/${media.container}`,
      container: media.container,
      video_codec: media.videoCodec,
      audio_codec: media.audioCodec,
      duration_seconds: media.durationSeconds,
      width: media.width,
      height: media.height,
    });
  }

  /**
   * For a video whose attempts ran out. The original file is kept, and the
   * thumbnail an attempt may have left behind is removed.
   *
   * Unlike `reject`, there is no transaction: an unreachable storage is a likely
   * reason for the attempts to run out, and undoing the status would leave the
   * video stuck in `processing`. A failure to remove is thrown, so the job is
   * repeated.
   */
  async markAsFailed(videoId: string): Promise<void> {
    await this.videos.update(this.stillProcessing(videoId), {
      processing_status: VideoProcessingStatus.FAILED,
      failure_reason: VideoFailureReason.PROCESSING_ERROR,
    });
    // The state, not the rows just updated, so a repeated job still removes it
    const failed = await this.videos.existsBy({
      id: videoId,
      processing_status: VideoProcessingStatus.FAILED,
    });
    if (failed) await this.storage.deleteObject(thumbnailKeyFor(videoId));
  }

  /** `null` when the file is not media at all. */
  private async readMedia(
    url: string,
    signal?: AbortSignal,
  ): Promise<MediaInfo | null> {
    try {
      return await this.probe.probe(url, signal);
    } catch (error) {
      if (error instanceof UnreadableMediaError) return null;
      throw error;
    }
  }

  /**
   * The status is committed only if the file is removed: a failure to remove it
   * leaves the video in `processing`, to be tried again.
   */
  private async reject(video: Video): Promise<void> {
    await this.videos.manager.transaction(async (manager) => {
      const { affected } = await manager.update(
        Video,
        this.stillProcessing(video.id),
        {
          processing_status: VideoProcessingStatus.FAILED,
          failure_reason: VideoFailureReason.UNSUPPORTED_FORMAT,
        },
      );
      if (!affected) return;
      await this.storage.deleteObject(video.storage_key);
    });
    this.logger.log(`Video ${video.id} has an unsupported format`);
  }

  /** Makes an update conditional, so a finished video is never overwritten. */
  private stillProcessing(id: string) {
    return { id, processing_status: VideoProcessingStatus.PROCESSING };
  }
}
