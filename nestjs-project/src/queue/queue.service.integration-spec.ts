import { TestingModule } from '@nestjs/testing';
import { PgBoss } from 'pg-boss';
import { DataSource } from 'typeorm';
import {
  createQueueTestingModule,
  dropQueueSchema,
} from '../test/create-queue-testing-module';
import { createTestDataSource } from '../test/create-test-data-source';
import { QUEUES } from './queue.constants';
import { QueueService } from './queue.service';

const SCHEMA = 'pgboss_service_test';

describe('QueueService (integration)', () => {
  let dataSource: DataSource;
  let module: TestingModule;
  let boss: PgBoss;
  let service: QueueService;

  const enqueue = (data: { video_id: string }) =>
    dataSource.transaction((manager) =>
      service.enqueue(QUEUES.VIDEO_PROCESSING, data, manager),
    );

  beforeAll(async () => {
    dataSource = createTestDataSource([], { synchronize: false });
    await dataSource.initialize();
    await dropQueueSchema(dataSource, SCHEMA);
    module = await createQueueTestingModule('producer', SCHEMA);
    boss = module.get(PgBoss);
    service = module.get(QueueService);
  }, 30000);

  beforeEach(async () => {
    await boss.deleteAllJobs();
  });

  afterAll(async () => {
    await module.close();
    await dropQueueSchema(dataSource, SCHEMA);
    await dataSource.destroy();
  });

  it('should publish the job with its payload', async () => {
    const jobId = await enqueue({ video_id: 'abc' });

    const jobs = await boss.fetch(QUEUES.VIDEO_PROCESSING);

    expect(jobs.map(({ id, data }) => ({ id, data }))).toEqual([
      { id: jobId, data: { video_id: 'abc' } },
    ]);
  });

  it('should create the queues with the specified options', async () => {
    expect(await boss.getQueue(QUEUES.VIDEO_PROCESSING)).toMatchObject({
      retryLimit: 3,
      retryDelay: 30,
      retryBackoff: true,
      expireInSeconds: 1800,
      heartbeatSeconds: 60,
      deadLetter: QUEUES.VIDEO_PROCESSING_DLQ,
    });
  });

  it('should retry the dead letter queue with backoff', async () => {
    expect(await boss.getQueue(QUEUES.VIDEO_PROCESSING_DLQ)).toMatchObject({
      retryLimit: 5,
      retryDelay: 30,
      retryBackoff: true,
    });
  });

  it('should let only the worker rewrite an existing queue', async () => {
    await boss.updateQueue(QUEUES.VIDEO_PROCESSING, { retryLimit: 9 });

    for (const [role, retryLimit] of [
      ['producer', 9],
      ['worker', 3],
    ] as const) {
      const other = await createQueueTestingModule(role, SCHEMA);
      expect(
        await other.get(PgBoss).getQueue(QUEUES.VIDEO_PROCESSING),
      ).toMatchObject({ retryLimit });
      await other.close();
    }
  }, 30000);

  it('should move a job that failed 4 times to the dead letter queue', async () => {
    await enqueue({ video_id: 'poisoned' });

    for (let attempt = 1; attempt <= 4; attempt++) {
      // Skip the retry backoff instead of waiting minutes for it.
      await dataSource.query(`UPDATE ${SCHEMA}.job SET start_after = now()`);
      const [job] = await boss.fetch(QUEUES.VIDEO_PROCESSING);
      expect(job).toBeDefined();
      expect(await boss.fetch(QUEUES.VIDEO_PROCESSING_DLQ)).toEqual([]);
      await boss.fail(QUEUES.VIDEO_PROCESSING, job.id);
    }

    const dead = await boss.fetch(QUEUES.VIDEO_PROCESSING_DLQ);
    expect(dead.map((job) => job.data)).toEqual([{ video_id: 'poisoned' }]);
  });

  it('should refuse a manager without an open transaction', async () => {
    await expect(
      service.enqueue(
        QUEUES.VIDEO_PROCESSING,
        { video_id: 'abc' },
        dataSource.manager,
      ),
    ).rejects.toThrow('open transaction');
    expect(await boss.fetch(QUEUES.VIDEO_PROCESSING)).toEqual([]);
  });
});
