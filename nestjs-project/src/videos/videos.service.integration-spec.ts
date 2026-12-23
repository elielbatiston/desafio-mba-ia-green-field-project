import type { TestingModule } from '@nestjs/testing';
import { DataSource, Repository } from 'typeorm';
import {
  VideoNotFoundException,
  VideoNotReadyException,
} from '../common/exceptions/domain.exception';
import { StorageService } from '../storage/storage.service';
import { dropQueueSchema } from '../test/create-queue-testing-module';
import { cleanAllTables } from '../test/create-test-data-source';
import {
  createTestBucket,
  createVideosTestingModule,
} from '../test/create-videos-testing-module';
import {
  createOwner,
  saveUploadedVideo,
  videoFields,
} from '../test/video-fixtures';
import { thumbnailKeyFor } from '../video-processing/video-processing.service';
import { Video, VideoProcessingStatus } from './entities/video.entity';
import { VideosService } from './videos.service';

const QUEUE_TEST_SCHEMA = 'pgboss_videos_service_test';
const BUCKET = 'videos-service-test';

describe('VideosService (integration)', () => {
  let module: TestingModule;
  let dataSource: DataSource;
  let service: VideosService;
  let videos: Repository<Video>;
  let storage: StorageService;
  const createdKeys: string[] = [];

  const createVideo = async (channelId: string) => {
    const fields = videoFields(channelId, { upload_id: 'multipart-upload-id' });
    await videos.insert(fields);
    return fields.public_id;
  };

  beforeAll(async () => {
    module = await createVideosTestingModule(
      QUEUE_TEST_SCHEMA,
      await createTestBucket(BUCKET),
    );
    dataSource = module.get(DataSource);
    service = module.get(VideosService);
    storage = module.get(StorageService);
    videos = dataSource.getRepository(Video);
  }, 30000);

  afterAll(async () => {
    await Promise.all(createdKeys.map((key) => storage.deleteObject(key)));
    await cleanAllTables(dataSource);
    await dropQueueSchema(dataSource, QUEUE_TEST_SCHEMA);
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

  describe('signed URLs', () => {
    const body = Buffer.alloc(1000, 'abcdefghij');

    /** A processed video, with its file and thumbnail in the storage. */
    const createReadyVideo = async () => {
      const owner = await createOwner(dataSource);
      // The fixture stores the file as video/mp4, so the override is observable
      const video = await saveUploadedVideo(
        dataSource,
        storage,
        owner.channelId,
        body,
        {
          processing_status: VideoProcessingStatus.READY,
          original_filename: 'Férias 2026.mp4',
          content_type: 'video/webm',
        },
      );
      const thumbnailKey = thumbnailKeyFor(video.id);
      await storage.putObject(thumbnailKey, Buffer.from('jpeg'), 'image/jpeg');
      await videos.update(video.id, { thumbnail_key: thumbnailKey });
      createdKeys.push(video.storage_key, thumbnailKey);
      return { publicId: video.public_id, userId: owner.userId };
    };

    it('should play a slice from the middle of the file with the detected type', async () => {
      const { publicId, userId } = await createReadyVideo();

      const { url } = await service.getPlaybackUrl(publicId, userId);
      const response = await fetch(url, {
        headers: { Range: 'bytes=500-599' },
      });

      expect(response.status).toBe(206);
      expect(response.headers.get('content-type')).toBe('video/webm');
      expect(await response.text()).toBe(body.subarray(500, 600).toString());
    });

    it('should download the file under its original name with the detected type', async () => {
      const { publicId, userId } = await createReadyVideo();

      const { url } = await service.getDownloadUrl(publicId, userId);
      const response = await fetch(url);

      expect(response.headers.get('content-type')).toBe('video/webm');
      const disposition = response.headers.get('content-disposition')!;
      expect(disposition).toContain('attachment');
      expect(disposition).toContain(
        `filename*=UTF-8''${encodeURIComponent('Férias 2026.mp4')}`,
      );
      expect(await response.text()).toBe(body.toString());
    });

    it('should serve the thumbnail from the storage', async () => {
      const { publicId, userId } = await createReadyVideo();

      const { thumbnailUrl } = await service.getDetails(publicId, userId);
      const response = await fetch(thumbnailUrl!);

      expect(response.headers.get('content-type')).toBe('image/jpeg');
      expect(await response.text()).toBe('jpeg');
    });
  });

  it.each([
    VideoProcessingStatus.UPLOADING,
    VideoProcessingStatus.PROCESSING,
    VideoProcessingStatus.FAILED,
  ])('should refuse playback and download while %s', async (status) => {
    const owner = await createOwner(dataSource);
    const fields = videoFields(owner.channelId, { processing_status: status });
    await videos.insert(fields);

    await expect(
      service.getPlaybackUrl(fields.public_id, owner.userId),
    ).rejects.toThrow(VideoNotReadyException);
    await expect(
      service.getDownloadUrl(fields.public_id, owner.userId),
    ).rejects.toThrow(VideoNotReadyException);
  });
});
