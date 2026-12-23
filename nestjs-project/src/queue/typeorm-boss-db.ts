import type { Db } from 'pg-boss';
import type { EntityManager } from 'typeorm';

/** The part of the `pg` client this adapter uses. */
interface PgClient {
  query(text: string, values?: unknown[]): Promise<{ rows: unknown[] }>;
}

/**
 * Lets pg-boss run its statements inside the TypeORM transaction of `manager`.
 *
 * It uses the raw `pg` client: `manager.query()` returns bare rows, while
 * pg-boss expects the `{ rows }` result of the driver.
 */
export function typeormBossDb(manager: EntityManager): Db {
  const { queryRunner } = manager;
  // Outside a transaction the job would be committed on its own.
  if (!queryRunner?.isTransactionActive) {
    throw new Error(
      'typeormBossDb requires the manager of an open transaction',
    );
  }

  return {
    async executeSql(text, values) {
      const client = (await queryRunner.connect()) as PgClient;
      return client.query(text, values);
    },
  };
}
