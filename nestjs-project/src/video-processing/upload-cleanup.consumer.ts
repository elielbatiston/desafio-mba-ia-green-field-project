import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { PgBoss } from 'pg-boss';
import { QUEUES } from '../queue/queue.constants';
import { UploadCleanupService } from './upload-cleanup.service';

/** Every hour, on the hour (UTC). */
export const UPLOAD_CLEANUP_CRON = '0 * * * *';

/** A job an hour does not call for the default polling, every two seconds. */
const POLLING_INTERVAL_SECONDS = 60;

@Injectable()
export class UploadCleanupConsumer implements OnApplicationBootstrap {
  constructor(
    private readonly boss: PgBoss,
    private readonly cleanup: UploadCleanupService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.boss.work(
      QUEUES.VIDEO_UPLOAD_CLEANUP,
      { pollingIntervalSeconds: POLLING_INTERVAL_SECONDS },
      async () => {
        await this.cleanup.removeExpiredUploads();
      },
    );
    // A queue has a single schedule: scheduling it again only replaces it
    await this.boss.schedule(QUEUES.VIDEO_UPLOAD_CLEANUP, UPLOAD_CLEANUP_CRON);
  }
}
