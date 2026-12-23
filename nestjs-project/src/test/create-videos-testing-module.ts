import { ConfigModule, type ConfigType } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import databaseConfig from '../config/database.config';
import storageConfig from '../config/storage.config';
import { QUEUE_SCHEMA } from '../queue/queue.constants';
import { QueueModule } from '../queue/queue.module';
import { createS3Client } from '../storage/create-s3-client';
import { setupStorage } from '../storage/setup-storage';
import { VideosModule } from '../videos/videos.module';
import { ALL_ENTITIES, createTestDataSource } from './create-test-data-source';

type StorageConfig = ConfigType<typeof storageConfig>;

/** Prepares a bucket owned by the calling spec and returns its configuration. */
export async function createTestBucket(bucket: string): Promise<StorageConfig> {
  // The public host is unreachable from inside the container.
  const config = {
    ...storageConfig(),
    publicEndpoint: storageConfig().endpoint,
    bucket,
  };
  const client = createS3Client(config, config.endpoint);
  await setupStorage(client, config);
  client.destroy();
  return config;
}

/** Compiles `VideosModule` over a pg-boss schema owned by the calling spec. */
export function createVideosTestingModule(
  queueSchema: string,
  storage: StorageConfig = storageConfig(),
): Promise<TestingModule> {
  return Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({
        isGlobal: true,
        load: [databaseConfig, storageConfig],
      }),
      TypeOrmModule.forRoot(createTestDataSource(ALL_ENTITIES).options),
      QueueModule.register('producer'),
      VideosModule,
    ],
  })
    .overrideProvider(storageConfig.KEY)
    .useValue(storage)
    .overrideProvider(QUEUE_SCHEMA)
    .useValue(queueSchema)
    .compile();
}
