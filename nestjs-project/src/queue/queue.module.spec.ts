import { Injectable, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { PgBoss } from 'pg-boss';
import { DataSource } from 'typeorm';
import {
  createQueueTestingModule,
  dropQueueSchema,
} from '../test/create-queue-testing-module';
import { createTestDataSource } from '../test/create-test-data-source';
import databaseConfig from '../config/database.config';
import { QUEUE_SCHEMA } from './queue.constants';
import { bossOptions, QueueModule } from './queue.module';
import { QueueService } from './queue.service';

const SCHEMA = 'pgboss_module_test';

describe('QueueModule', () => {
  let dataSource: DataSource;

  const connections = async (role: string): Promise<number> => {
    const rows = await dataSource.query<unknown[]>(
      'SELECT 1 FROM pg_stat_activity WHERE application_name = $1',
      [`streamtube-${SCHEMA}-${role}`],
    );
    return rows.length;
  };

  beforeAll(async () => {
    dataSource = createTestDataSource([], { synchronize: false });
    await dataSource.initialize();
  });

  beforeEach(async () => {
    await dropQueueSchema(dataSource, SCHEMA);
  });

  afterAll(async () => {
    await dropQueueSchema(dataSource, SCHEMA);
    await dataSource.destroy();
  });

  it.each([
    ['producer', false],
    ['worker', true],
  ] as const)(
    'should turn maintenance and scheduling on only for the worker (%s)',
    (role, runsMaintenance) => {
      expect(bossOptions(role, databaseConfig(), SCHEMA)).toMatchObject({
        supervise: runsMaintenance,
        schedule: runsMaintenance,
      });
    },
  );

  it.each(['producer', 'worker'] as const)(
    'should compile as %s and release its connections on close',
    async (role) => {
      const module = await createQueueTestingModule(role, SCHEMA);

      expect(module.get(QueueService)).toBeInstanceOf(QueueService);
      expect(await connections(role)).toBeGreaterThan(0);

      await module.close();

      expect(await connections(role)).toBe(0);
    },
    30000,
  );

  it('should serve feature modules that do not import it', async () => {
    @Injectable()
    class Consumer {
      constructor(readonly queue: QueueService) {}
    }
    @Module({ providers: [Consumer] })
    class FeatureModule {}

    const module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, load: [databaseConfig] }),
        QueueModule.register('producer'),
        FeatureModule,
      ],
    })
      .overrideProvider(QUEUE_SCHEMA)
      .useValue(SCHEMA)
      .compile();

    expect(module.get(Consumer).queue).toBe(module.get(QueueService));
    await module.close();
  }, 30000);

  it('should start the API and the worker together on an empty database', async () => {
    const modules = await Promise.all([
      createQueueTestingModule('producer', SCHEMA),
      createQueueTestingModule('worker', SCHEMA),
    ]);

    const queues = await modules[0].get(PgBoss).getQueues();
    // pg-boss keeps internal queues of its own, prefixed with `__pgboss__`.
    const names = queues
      .map((queue) => queue.name)
      .filter((name) => !name.startsWith('__pgboss__'));
    expect(names.sort()).toEqual([
      'video-processing',
      'video-processing-dlq',
      'video-upload-cleanup',
    ]);
    await Promise.all(modules.map((module) => module.close()));
  }, 30000);
});
