import type { Type } from '@nestjs/common';
import { ConfigModule, type ConfigType } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import databaseConfig from '../config/database.config';
import storageConfig from '../config/storage.config';
import { QUEUE_SCHEMA } from '../queue/queue.constants';
import { QueueModule, type QueueRole } from '../queue/queue.module';
import { ALL_ENTITIES, createTestDataSource } from './create-test-data-source';

interface FeatureTestingOptions {
  feature: Type;
  role: QueueRole;
  queueSchema: string;
  storage: ConfigType<typeof storageConfig>;
}

/** A feature module over the database, the queue and the storage. */
export function createFeatureTestingModule({
  feature,
  role,
  queueSchema,
  storage,
}: FeatureTestingOptions): Promise<TestingModule> {
  return Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({
        isGlobal: true,
        load: [databaseConfig, storageConfig],
      }),
      TypeOrmModule.forRoot(createTestDataSource(ALL_ENTITIES).options),
      QueueModule.register(role),
      feature,
    ],
  })
    .overrideProvider(storageConfig.KEY)
    .useValue(storage)
    .overrideProvider(QUEUE_SCHEMA)
    .useValue(queueSchema)
    .compile();
}
