import { Test } from '@nestjs/testing';
import { getRepositoryToken, TypeOrmModule } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  createTestDataSource,
  ALL_ENTITIES,
} from '../test/create-test-data-source';
import { Video } from './entities/video.entity';
import { VideosModule } from './videos.module';

describe('VideosModule', () => {
  it('should compile with TypeOrmModule.forFeature([Video])', async () => {
    const module = await Test.createTestingModule({
      imports: [
        TypeOrmModule.forRoot(createTestDataSource(ALL_ENTITIES).options),
        VideosModule,
      ],
    }).compile();

    expect(
      module
        .select(VideosModule)
        .get<Repository<Video>>(getRepositoryToken(Video)),
    ).toBeInstanceOf(Repository);
    await module.close();
  }, 30000);
});
