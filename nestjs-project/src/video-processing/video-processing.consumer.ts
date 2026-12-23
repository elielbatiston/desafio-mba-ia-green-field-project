import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { PgBoss } from 'pg-boss';
import { type QueuePayloads, QUEUES } from '../queue/queue.constants';
import { VideoProcessingService } from './video-processing.service';

/** Takes one job at a time from each queue (the pg-boss default). */
@Injectable()
export class VideoProcessingConsumer implements OnApplicationBootstrap {
  private readonly logger = new Logger(VideoProcessingConsumer.name);

  constructor(
    private readonly boss: PgBoss,
    private readonly processing: VideoProcessingService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.boss.work<QueuePayloads[typeof QUEUES.VIDEO_PROCESSING]>(
      QUEUES.VIDEO_PROCESSING,
      ([job]) =>
        this.logFailure(`Failed to process video ${job.data.video_id}`, () =>
          this.processing.process(job.data.video_id, job.signal),
        ),
    );
    await this.boss.work<QueuePayloads[typeof QUEUES.VIDEO_PROCESSING_DLQ]>(
      QUEUES.VIDEO_PROCESSING_DLQ,
      ([job]) =>
        this.logFailure(
          `Failed to mark video ${job.data.video_id} as failed`,
          () => this.processing.markAsFailed(job.data.video_id),
        ),
    );
  }

  private async logFailure(
    message: string,
    work: () => Promise<void>,
  ): Promise<void> {
    try {
      await work();
    } catch (error) {
      this.logger.error(message, error instanceof Error ? error.stack : error);
      // pg-boss retries the job, and dead-letters it after the last attempt
      throw error;
    }
  }
}
