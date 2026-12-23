import { TestingModule } from '@nestjs/testing';
import { PgBoss } from 'pg-boss';
import { DataSource, EntityManager } from 'typeorm';
import {
  createQueueTestingModule,
  dropQueueSchema,
} from '../test/create-queue-testing-module';
import { createTestDataSource } from '../test/create-test-data-source';
import { QUEUES } from './queue.constants';
import { typeormBossDb } from './typeorm-boss-db';

const SCHEMA = 'pgboss_db_test';

describe('typeormBossDb (integration)', () => {
  let dataSource: DataSource;
  let module: TestingModule;
  let boss: PgBoss;

  const writeRowAndSend = async (manager: EntityManager) => {
    await manager.query(`INSERT INTO ${SCHEMA}.probe (id) VALUES ('row')`);
    await boss.send(
      QUEUES.VIDEO_PROCESSING,
      { video_id: 'abc' },
      { db: typeormBossDb(manager) },
    );
  };

  const persisted = async () => ({
    rows: (await dataSource.query<unknown[]>(`SELECT 1 FROM ${SCHEMA}.probe`))
      .length,
    jobs: (await boss.findJobs(QUEUES.VIDEO_PROCESSING)).length,
  });

  beforeAll(async () => {
    dataSource = createTestDataSource([], { synchronize: false });
    await dataSource.initialize();
    await dropQueueSchema(dataSource, SCHEMA);
    module = await createQueueTestingModule('producer', SCHEMA);
    boss = module.get(PgBoss);
    await dataSource.query(`CREATE TABLE ${SCHEMA}.probe (id text)`);
  }, 30000);

  beforeEach(async () => {
    await boss.deleteAllJobs();
    await dataSource.query(`DELETE FROM ${SCHEMA}.probe`);
  });

  afterAll(async () => {
    await module.close();
    await dropQueueSchema(dataSource, SCHEMA);
    await dataSource.destroy();
  });

  it('should keep the row and the job when the transaction commits', async () => {
    await dataSource.transaction(writeRowAndSend);

    expect(await persisted()).toEqual({ rows: 1, jobs: 1 });
  });

  it('should discard the row and the job when the transaction rolls back', async () => {
    await expect(
      dataSource.transaction(async (manager) => {
        await writeRowAndSend(manager);
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');

    expect(await persisted()).toEqual({ rows: 0, jobs: 0 });
  });
});
