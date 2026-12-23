import { TestingModule } from '@nestjs/testing';
import { PgBoss } from 'pg-boss';
import { DataSource } from 'typeorm';
import { QUEUES } from '../queue/queue.constants';
import { StorageService } from '../storage/storage.service';
import { createProcessingTestingModule } from '../test/create-processing-testing-module';
import { dropQueueSchema } from '../test/create-queue-testing-module';
import {
  ALL_ENTITIES,
  cleanAllTables,
  createTestDataSource,
} from '../test/create-test-data-source';
import { until } from '../test/until';
import { createOwner, videoFields } from '../test/video-fixtures';
import { Video } from '../videos/entities/video.entity';
import { UPLOAD_CLEANUP_CRON } from './upload-cleanup.consumer';

const SCHEMA = 'pgboss_upload_cleanup_consumer_test';

describe('UploadCleanupConsumer (integration)', () => {
  let dataSource: DataSource;
  let module: TestingModule;

  /** `beforeStart` runs while nothing consumes the queue yet. */
  async function startWorker(
    beforeStart?: () => Promise<unknown>,
  ): Promise<void> {
    module = await createProcessingTestingModule(
      SCHEMA,
      'upload-cleanup-consumer-test',
    );
    await beforeStart?.();
    await module.init();
  }

  beforeAll(async () => {
    dataSource = createTestDataSource(ALL_ENTITIES, { synchronize: false });
    await dataSource.initialize();
    await dropQueueSchema(dataSource, SCHEMA);
    await startWorker();
  }, 30000);

  afterAll(async () => {
    await module.close();
    await cleanAllTables(dataSource);
    await dropQueueSchema(dataSource, SCHEMA);
    await dataSource.destroy();
  }, 40000);

  it('should keep a single hourly schedule across restarts', async () => {
    await module.close();
    await startWorker();

    const schedules = await module.get(PgBoss).getSchedules();

    expect(schedules).toHaveLength(1);
    expect(schedules[0]).toMatchObject({
      name: QUEUES.VIDEO_UPLOAD_CLEANUP,
      cron: UPLOAD_CLEANUP_CRON,
    });
  }, 30000);

  it('should remove expired drafts when a job arrives', async () => {
    await cleanAllTables(dataSource);
    const { channelId } = await createOwner(dataSource);
    const fields = videoFields(channelId, {
      upload_expires_at: new Date(Date.now() - 60_000),
    });
    const uploadId = await module
      .get(StorageService)
      .createMultipartUpload(fields.storage_key, 'video/mp4');
    const videos = dataSource.getRepository(Video);
    await videos.insert({ ...fields, upload_id: uploadId });

    await module.close();
    // What the schedule does when its time comes. Sent before the worker is
    // up: an idle one only looks at the queue once a minute.
    await startWorker(() =>
      module.get(PgBoss).send(QUEUES.VIDEO_UPLOAD_CLEANUP),
    );

    await until(
      () => videos.existsBy({ id: fields.id }),
      (exists) => !exists,
    );
  }, 30000);
});
