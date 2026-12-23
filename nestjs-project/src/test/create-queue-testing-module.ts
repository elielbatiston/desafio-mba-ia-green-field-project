import { ConfigModule } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import type { DataSource } from 'typeorm';
import databaseConfig from '../config/database.config';
import { QUEUE_SCHEMA } from '../queue/queue.constants';
import { QueueModule, type QueueRole } from '../queue/queue.module';

/** Compiles `QueueModule` over a pg-boss schema owned by the calling spec. */
export function createQueueTestingModule(
  role: QueueRole,
  schema: string,
): Promise<TestingModule> {
  return Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({ isGlobal: true, load: [databaseConfig] }),
      QueueModule.register(role),
    ],
  })
    .overrideProvider(QUEUE_SCHEMA)
    .useValue(schema)
    .compile();
}

export async function dropQueueSchema(
  dataSource: DataSource,
  schema: string,
): Promise<void> {
  await dataSource.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
}
