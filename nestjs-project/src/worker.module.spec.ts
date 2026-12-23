import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { PgBoss } from 'pg-boss';
import { DataSource, Repository } from 'typeorm';
import { QUEUE_SCHEMA, QUEUES } from './queue/queue.constants';
import { StorageService } from './storage/storage.service';
import { dropQueueSchema } from './test/create-queue-testing-module';
import { Video } from './videos/entities/video.entity';
import { WorkerModule } from './worker.module';

const QUEUE_TEST_SCHEMA = 'pgboss_worker_module_test';

describe('WorkerModule', () => {
  it('should compile and expose what the consumers use', async () => {
    const module = await Test.createTestingModule({ imports: [WorkerModule] })
      .overrideProvider(QUEUE_SCHEMA)
      .useValue(QUEUE_TEST_SCHEMA)
      .compile();

    expect(module.get(StorageService)).toBeInstanceOf(StorageService);
    expect(module.get(getRepositoryToken(Video))).toBeInstanceOf(Repository);
    const queue = await module.get(PgBoss).getQueue(QUEUES.VIDEO_PROCESSING);
    expect(queue?.deadLetter).toBe(QUEUES.VIDEO_PROCESSING_DLQ);

    await dropQueueSchema(module.get(DataSource), QUEUE_TEST_SCHEMA);
    await module.close();
  }, 30000);
});
