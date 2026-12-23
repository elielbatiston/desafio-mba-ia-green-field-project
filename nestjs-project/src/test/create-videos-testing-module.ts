import type { ConfigType } from '@nestjs/config';
import type { TestingModule } from '@nestjs/testing';
import storageConfig from '../config/storage.config';
import { createS3Client } from '../storage/create-s3-client';
import { setupStorage } from '../storage/setup-storage';
import { VideosModule } from '../videos/videos.module';
import { createFeatureTestingModule } from './create-feature-testing-module';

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
  return createFeatureTestingModule({
    feature: VideosModule,
    role: 'producer',
    queueSchema,
    storage,
  });
}
