import { TestingModule } from '@nestjs/testing';
import { DataSource, DeepPartial } from 'typeorm';
import { StorageService } from '../storage/storage.service';
import { createProcessingTestingModule } from '../test/create-processing-testing-module';
import { cleanAllTables } from '../test/create-test-data-source';
import { dropQueueSchema } from '../test/create-queue-testing-module';
import { generateMedia, H264, testPicture } from '../test/media-fixtures';
import { createOwner, saveUploadedVideo } from '../test/video-fixtures';
import {
  Video,
  VideoFailureReason,
  VideoProcessingStatus,
} from '../videos/entities/video.entity';
import {
  thumbnailKeyFor,
  VideoProcessingService,
} from './video-processing.service';

const SCHEMA = 'pgboss_processing_service_test';

describe('VideoProcessingService (integration)', () => {
  let module: TestingModule;
  let dataSource: DataSource;
  let storage: StorageService;
  let service: VideoProcessingService;
  let channelId: string;
  let mp4: Buffer;
  let webm: Buffer;
  const keys: string[] = [];

  beforeAll(async () => {
    [module, mp4, webm] = await Promise.all([
      createProcessingTestingModule(SCHEMA, 'video-processing-service-test'),
      generateMedia('video.mp4', [...testPicture(), ...H264]),
      generateMedia('video.webm', [...testPicture(), '-c:v', 'libvpx']),
    ]);
    dataSource = module.get(DataSource);
    storage = module.get(StorageService);
    service = module.get(VideoProcessingService);
  }, 60000);

  beforeEach(async () => {
    await cleanAllTables(dataSource);
    ({ channelId } = await createOwner(dataSource));
  });

  afterAll(async () => {
    await Promise.all(keys.map((key) => storage.deleteObject(key)));
    await cleanAllTables(dataSource);
    await dropQueueSchema(dataSource, SCHEMA);
    await module.close();
  });

  async function store(
    body: Buffer,
    overrides: DeepPartial<Video> = {},
  ): Promise<Video> {
    const video = await saveUploadedVideo(
      dataSource,
      storage,
      channelId,
      body,
      overrides,
    );
    keys.push(video.storage_key, thumbnailKeyFor(video.id));
    return video;
  }

  const reload = ({ id }: Video) =>
    dataSource.getRepository(Video).findOneByOrFail({ id });

  it('should take an MP4 to ready, with metadata and thumbnail', async () => {
    const video = await store(mp4);

    await service.process(video.id);

    const processed = await reload(video);
    expect(processed).toMatchObject({
      processing_status: VideoProcessingStatus.READY,
      failure_reason: null,
      content_type: 'video/mp4',
      container: 'mp4',
      video_codec: 'h264',
      audio_codec: null,
      width: 320,
      height: 240,
      thumbnail_key: `videos/${video.id}/thumbnail.jpg`,
    });
    expect(processed.duration_seconds).toBeCloseTo(1, 0);
    expect(
      await storage.getObjectSize(processed.thumbnail_key!),
    ).toBeGreaterThan(0);
  }, 30000);

  it('should replace the declared content type with the detected one', async () => {
    const video = await store(webm, { content_type: 'video/mp4' });

    await service.process(video.id);

    expect(await reload(video)).toMatchObject({
      processing_status: VideoProcessingStatus.READY,
      content_type: 'video/webm',
      container: 'webm',
    });
  }, 30000);

  it('should fail a text file declared as MP4 and remove it', async () => {
    const video = await store(Buffer.from('this is not a video\n'));

    await service.process(video.id);

    expect(await reload(video)).toMatchObject({
      processing_status: VideoProcessingStatus.FAILED,
      failure_reason: VideoFailureReason.UNSUPPORTED_FORMAT,
      thumbnail_key: null,
    });
    expect(await storage.getObjectSize(video.storage_key)).toBeNull();
  }, 30000);

  it('should stay in processing while the file cannot be removed', async () => {
    const video = await store(Buffer.from('this is not a video\n'));
    jest
      .spyOn(storage, 'deleteObject')
      .mockRejectedValueOnce(new Error('storage is down'));

    await expect(service.process(video.id)).rejects.toThrow('storage is down');

    expect(await reload(video)).toMatchObject({
      processing_status: VideoProcessingStatus.PROCESSING,
      failure_reason: null,
    });
  }, 30000);

  it('should not change a ready video when the job is delivered again', async () => {
    const video = await store(mp4, {
      processing_status: VideoProcessingStatus.READY,
    });
    const first = await reload(video);

    await service.process(video.id);
    await service.markAsFailed(video.id);

    expect(await reload(video)).toEqual(first);
  }, 30000);

  const storeThumbnail = async (video: Video) => {
    const key = thumbnailKeyFor(video.id);
    await storage.putObject(key, Buffer.from('jpeg'), 'image/jpeg');
    return key;
  };

  it('should remove the thumbnail of an exhausted video', async () => {
    const video = await store(mp4);
    const thumbnailKey = await storeThumbnail(video);

    await service.markAsFailed(video.id);

    expect(await storage.getObjectSize(thumbnailKey)).toBeNull();
    expect(await storage.getObjectSize(video.storage_key)).toBe(mp4.length);
  });

  it('should keep the thumbnail of a ready video', async () => {
    const video = await store(mp4, {
      processing_status: VideoProcessingStatus.READY,
    });
    const thumbnailKey = await storeThumbnail(video);

    await service.markAsFailed(video.id);

    expect(await storage.getObjectSize(thumbnailKey)).toBe(4);
  });

  it('should mark an exhausted video without thumbnail as failed', async () => {
    const video = await store(mp4);

    await service.markAsFailed(video.id);

    expect(await reload(video)).toMatchObject({
      processing_status: VideoProcessingStatus.FAILED,
      failure_reason: VideoFailureReason.PROCESSING_ERROR,
    });
    expect(await storage.getObjectSize(video.storage_key)).toBe(mp4.length);
  });
});
