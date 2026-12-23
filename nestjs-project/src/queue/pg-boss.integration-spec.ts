import { PgBoss } from 'pg-boss';
import { DataSource } from 'typeorm';
import databaseConfig from '../config/database.config';
import { createTestDataSource } from '../test/create-test-data-source';

const SCHEMA = 'pgboss_compat_test';
const QUEUE = 'compat-check';

describe('pg-boss in the CommonJS project', () => {
  const db = databaseConfig();
  const connection = {
    host: db.host,
    port: db.port,
    user: db.username,
    password: db.password,
    database: db.name,
  };
  let dataSource: DataSource;

  const publicTables = async (): Promise<string[]> => {
    const rows = await dataSource.query<{ tablename: string }[]>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`,
    );
    return rows.map((row) => row.tablename);
  };

  beforeAll(async () => {
    dataSource = createTestDataSource([], { synchronize: false });
    await dataSource.initialize();
    await dataSource.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
  });

  afterAll(async () => {
    await dataSource.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
    await dataSource.destroy();
  });

  it('runs a full job cycle in its own schema and releases its connections', async () => {
    const tablesBefore = await publicTables();
    const applicationName = 'pgboss-compat-test';
    const boss = new PgBoss({
      ...connection,
      schema: SCHEMA,
      application_name: applicationName,
    });
    const errors: Error[] = [];
    boss.on('error', (error) => errors.push(error));
    const received: unknown[] = [];

    await boss.start();
    try {
      await boss.createQueue(QUEUE);
      await boss.send(QUEUE, { video_id: 'abc' });
      await new Promise<void>((resolve, reject) => {
        boss
          .work(QUEUE, { pollingIntervalSeconds: 0.5 }, ([job]) => {
            received.push(job.data);
            resolve();
            return Promise.resolve();
          })
          .catch(reject);
      });
    } finally {
      await boss.stop();
    }

    expect(received).toEqual([{ video_id: 'abc' }]);
    expect(errors).toEqual([]);
    expect(await publicTables()).toEqual(tablesBefore);
    const connections = await dataSource.query<unknown[]>(
      'SELECT 1 FROM pg_stat_activity WHERE application_name = $1',
      [applicationName],
    );
    expect(connections).toHaveLength(0);
  }, 30000);
});
