import { getRepositoryToken, TypeOrmModule } from '@nestjs/typeorm';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource, Repository } from 'typeorm';
import { VideoNotFoundException } from '../common/exceptions/domain.exception';
import {
  ALL_ENTITIES,
  cleanAllTables,
  createTestDataSource,
} from '../test/create-test-data-source';
import { createOwner, videoFields } from '../test/video-fixtures';
import { Video } from './entities/video.entity';
import { VideosService } from './videos.service';

describe('VideosService (integration)', () => {
  let module: TestingModule;
  let dataSource: DataSource;
  let service: VideosService;
  let videos: Repository<Video>;

  const createVideo = async (channelId: string) => {
    const fields = videoFields(channelId, { upload_id: 'multipart-upload-id' });
    await videos.insert(fields);
    return fields.public_id;
  };

  beforeAll(async () => {
    module = await Test.createTestingModule({
      imports: [
        TypeOrmModule.forRoot(createTestDataSource(ALL_ENTITIES).options),
        TypeOrmModule.forFeature([Video]),
      ],
      providers: [VideosService],
    }).compile();
    dataSource = module.get(DataSource);
    service = module.get(VideosService);
    videos = module.get(getRepositoryToken(Video));
  });

  afterAll(async () => {
    await cleanAllTables(dataSource);
    await module.close();
  });

  beforeEach(() => cleanAllTables(dataSource));

  it('should return the video to its owner, without upload_id', async () => {
    const owner = await createOwner(dataSource);
    const publicId = await createVideo(owner.channelId);

    const video = await service.findOwned(publicId, owner.userId);

    expect(video.public_id).toBe(publicId);
    expect(video.upload_id).toBeUndefined();
  });

  it('should return upload_id only when asked for', async () => {
    const owner = await createOwner(dataSource);
    const publicId = await createVideo(owner.channelId);

    const video = await service.findOwned(publicId, owner.userId, {
      withUploadId: true,
    });

    expect(video.upload_id).toBe('multipart-upload-id');
  });

  it('should report a video of another user as not found', async () => {
    const owner = await createOwner(dataSource);
    const other = await createOwner(dataSource, 'other');
    const publicId = await createVideo(owner.channelId);

    await expect(service.findOwned(publicId, other.userId)).rejects.toThrow(
      VideoNotFoundException,
    );
  });

  it('should report an unknown public_id as not found', async () => {
    const owner = await createOwner(dataSource);

    await expect(
      service.findOwned('missing-id0', owner.userId),
    ).rejects.toThrow(VideoNotFoundException);
  });
});
