import { DataSource } from 'typeorm';
import { createProcessingTestingModule } from '../test/create-processing-testing-module';
import { dropQueueSchema } from '../test/create-queue-testing-module';
import { VideoProcessingConsumer } from './video-processing.consumer';

const SCHEMA = 'pgboss_processing_module_test';

describe('VideoProcessingModule', () => {
  it('should compile with its consumer', async () => {
    const module = await createProcessingTestingModule(
      SCHEMA,
      'video-processing-module-test',
    );

    expect(module.get(VideoProcessingConsumer)).toBeInstanceOf(
      VideoProcessingConsumer,
    );

    await dropQueueSchema(module.get(DataSource), SCHEMA);
    await module.close();
  }, 30000);
});
