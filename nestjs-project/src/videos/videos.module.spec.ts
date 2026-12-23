import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { dropQueueSchema } from '../test/create-queue-testing-module';
import { createVideosTestingModule } from '../test/create-videos-testing-module';
import { Video } from './entities/video.entity';
import { VideoUploadsService } from './video-uploads.service';
import { VideosModule } from './videos.module';
import { VideosService } from './videos.service';

const QUEUE_TEST_SCHEMA = 'pgboss_videos_module_test';

describe('VideosModule', () => {
  it('should compile and expose the video services', async () => {
    const module = await createVideosTestingModule(QUEUE_TEST_SCHEMA);

    expect(
      module
        .select(VideosModule)
        .get<Repository<Video>>(getRepositoryToken(Video)),
    ).toBeInstanceOf(Repository);
    expect(module.get(VideosService)).toBeInstanceOf(VideosService);
    expect(module.get(VideoUploadsService)).toBeInstanceOf(VideoUploadsService);
    await dropQueueSchema(module.get(DataSource), QUEUE_TEST_SCHEMA);
    await module.close();
  }, 30000);
});
