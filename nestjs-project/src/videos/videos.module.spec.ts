import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { getRepositoryToken, TypeOrmModule } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import storageConfig from '../config/storage.config';
import {
  createTestDataSource,
  ALL_ENTITIES,
} from '../test/create-test-data-source';
import { Video } from './entities/video.entity';
import { VideoUploadsService } from './video-uploads.service';
import { VideosModule } from './videos.module';
import { VideosService } from './videos.service';

describe('VideosModule', () => {
  it('should compile and expose the video services', async () => {
    const module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, load: [storageConfig] }),
        TypeOrmModule.forRoot(createTestDataSource(ALL_ENTITIES).options),
        VideosModule,
      ],
    }).compile();

    expect(
      module
        .select(VideosModule)
        .get<Repository<Video>>(getRepositoryToken(Video)),
    ).toBeInstanceOf(Repository);
    expect(module.get(VideosService)).toBeInstanceOf(VideosService);
    expect(module.get(VideoUploadsService)).toBeInstanceOf(VideoUploadsService);
    await module.close();
  }, 30000);
});
