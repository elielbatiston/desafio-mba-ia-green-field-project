import type { TestingModule } from '@nestjs/testing';
import { VideoProcessingModule } from '../video-processing/video-processing.module';
import { createFeatureTestingModule } from './create-feature-testing-module';
import { createTestBucket } from './create-videos-testing-module';

/**
 * Compiles `VideoProcessingModule` over a pg-boss schema and a bucket owned by
 * the calling spec. Jobs are only consumed after `init()`.
 */
export async function createProcessingTestingModule(
  queueSchema: string,
  bucket: string,
): Promise<TestingModule> {
  return createFeatureTestingModule({
    feature: VideoProcessingModule,
    role: 'worker',
    queueSchema,
    storage: await createTestBucket(bucket),
  });
}
