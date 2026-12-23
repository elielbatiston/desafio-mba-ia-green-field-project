import { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { PgBoss } from 'pg-boss';
import { DataSource, Repository } from 'typeorm';
import { QUEUES } from '../queue/queue.constants';
import { QueueService } from '../queue/queue.service';
import { StorageService } from '../storage/storage.service';
import { createProcessingTestingModule } from '../test/create-processing-testing-module';
import { dropQueueSchema } from '../test/create-queue-testing-module';
import {
  ALL_ENTITIES,
  cleanAllTables,
  createTestDataSource,
} from '../test/create-test-data-source';
import { generateMedia, H264, testPicture } from '../test/media-fixtures';
import { until } from '../test/until';
import { createOwner, saveUploadedVideo } from '../test/video-fixtures';
import {
  Video,
  VideoFailureReason,
  VideoProcessingStatus,
} from '../videos/entities/video.entity';
import { ThumbnailService } from './thumbnail.service';
import { thumbnailKeyFor } from './video-processing.service';

const SCHEMA = 'pgboss_processing_consumer_test';
const BUCKET = 'video-processing-consumer-test';
const UNREACHABLE = { url: 'http://unreachable:1/file', expiresAt: new Date() };

describe('VideoProcessingConsumer (integration)', () => {
  let dataSource: DataSource;
  let module: TestingModule;
  let mp4: Buffer;
  let channelId: string;
  const keys: string[] = [];

  /** A consuming worker that retries at once, instead of after 30 seconds. */
  async function startWorker(): Promise<void> {
    module = await createProcessingTestingModule(SCHEMA, BUCKET);
    for (const queue of [
      QUEUES.VIDEO_PROCESSING,
      QUEUES.VIDEO_PROCESSING_DLQ,
    ]) {
      await module
        .get(PgBoss)
        .updateQueue(queue, { retryDelay: 0, retryBackoff: false });
    }
    await module.init();
  }

  beforeAll(async () => {
    dataSource = createTestDataSource(ALL_ENTITIES, { synchronize: false });
    await dataSource.initialize();
    await dropQueueSchema(dataSource, SCHEMA);
    mp4 = await generateMedia('video.mp4', [...testPicture(), ...H264]);
    await startWorker();
  }, 60000);

  beforeEach(async () => {
    await cleanAllTables(dataSource);
    ({ channelId } = await createOwner(dataSource));
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    const storage = module.get(StorageService);
    await Promise.all(keys.map((key) => storage.deleteObject(key)));
    await module.close();
    await cleanAllTables(dataSource);
    await dropQueueSchema(dataSource, SCHEMA);
    await dataSource.destroy();
  }, 40000);

  async function uploadedVideo(): Promise<Video> {
    const video = await saveUploadedVideo(
      dataSource,
      module.get(StorageService),
      channelId,
      mp4,
    );
    keys.push(video.storage_key, thumbnailKeyFor(video.id));
    return video;
  }

  const publish = ({ id }: Video) =>
    module
      .get(DataSource)
      .transaction((manager) =>
        module
          .get(QueueService)
          .enqueue(QUEUES.VIDEO_PROCESSING, { video_id: id }, manager),
      );

  const finished = ({ id }: Video) =>
    until(
      () => dataSource.getRepository(Video).findOneByOrFail({ id }),
      (v) => v.processing_status !== VideoProcessingStatus.PROCESSING,
    );

  const jobState = (jobId: string) =>
    until(
      async () => {
        const [job] = await module
          .get(PgBoss)
          .findJobs(QUEUES.VIDEO_PROCESSING, { id: jobId });
        return job;
      },
      (job) => job.state === 'completed' || job.state === 'failed',
    );

  it('should consume the job of an uploaded video, also when repeated', async () => {
    const video = await uploadedVideo();

    await publish(video);
    const processed = await finished(video);
    const repeated = await publish(video);

    expect(processed.processing_status).toBe(VideoProcessingStatus.READY);
    expect((await jobState(repeated)).state).toBe('completed');
    expect(await finished(video)).toEqual(processed);
  }, 30000);

  it('should try again while the storage is out, and finish when it returns', async () => {
    const video = await uploadedVideo();
    const sign = jest
      .spyOn(module.get(StorageService), 'signGetUrl')
      .mockResolvedValueOnce(UNREACHABLE)
      .mockResolvedValueOnce(UNREACHABLE);

    const jobId = await publish(video);

    expect((await finished(video)).processing_status).toBe(
      VideoProcessingStatus.READY,
    );
    expect((await jobState(jobId)).retryCount).toBe(2);
    expect(sign).toHaveBeenCalledTimes(3);
  }, 30000);

  it('should fail the video after the last attempt and keep the original', async () => {
    const video = await uploadedVideo();
    const sign = jest
      .spyOn(module.get(StorageService), 'signGetUrl')
      .mockResolvedValue(UNREACHABLE);

    await publish(video);

    expect(await finished(video)).toMatchObject({
      processing_status: VideoProcessingStatus.FAILED,
      failure_reason: VideoFailureReason.PROCESSING_ERROR,
    });
    expect(sign).toHaveBeenCalledTimes(4);
    expect(
      await module.get(StorageService).getObjectSize(video.storage_key),
    ).toBe(mp4.length);
  }, 30000);

  /** Makes every attempt fail after it has saved the thumbnail. */
  function failToSaveReady() {
    const videos = module.get<Repository<Video>>(getRepositoryToken(Video));
    return jest
      .spyOn(videos, 'update')
      .mockImplementation((criteria, values) =>
        values.processing_status === VideoProcessingStatus.READY
          ? Promise.reject(new Error('database is down'))
          : videos.manager.update(Video, criteria, values),
      );
  }

  const thumbnailSize = ({ id }: Video) =>
    module.get(StorageService).getObjectSize(thumbnailKeyFor(id));

  it('should fail the video first, then remove the saved thumbnail on a new attempt', async () => {
    const video = await uploadedVideo();
    const storage = module.get(StorageService);
    const put = jest.spyOn(storage, 'putObject');
    let atFirstRemoval: { status: string; size: number | null } | undefined;
    const remove = jest
      .spyOn(storage, 'deleteObject')
      .mockImplementationOnce(async () => {
        const { processing_status } = await dataSource
          .getRepository(Video)
          .findOneByOrFail({ id: video.id });
        atFirstRemoval = {
          status: processing_status,
          size: await thumbnailSize(video),
        };
        throw new Error('storage is down');
      });
    failToSaveReady();

    await publish(video);

    expect(await finished(video)).toMatchObject({
      processing_status: VideoProcessingStatus.FAILED,
      failure_reason: VideoFailureReason.PROCESSING_ERROR,
    });
    await until(
      () => thumbnailSize(video),
      (size) => size === null,
    );
    expect(atFirstRemoval?.status).toBe(VideoProcessingStatus.FAILED);
    expect(atFirstRemoval?.size).toBeGreaterThan(0);
    expect(remove).toHaveBeenCalledTimes(2);
    expect(put).toHaveBeenCalledTimes(4);
    expect(await storage.getObjectSize(video.storage_key)).toBe(mp4.length);
  }, 30000);

  it('should resume the job of a worker stopped in the middle of it', async () => {
    const video = await uploadedVideo();
    let interrupted: AbortSignal | undefined;
    const started = new Promise<void>((resolve) => {
      jest
        .spyOn(module.get(ThumbnailService), 'extract')
        .mockImplementation((_url, _duration, signal) => {
          interrupted = signal;
          resolve();
          return new Promise((_, reject) =>
            signal!.addEventListener('abort', () => reject(new Error('abort'))),
          );
        });
    });
    await publish(video);
    await started;

    // What shutting the worker down does once the grace period is over
    await module.get(PgBoss).stop({ timeout: 500 });
    await module.close();
    expect(interrupted?.aborted).toBe(true);

    await startWorker();

    expect((await finished(video)).processing_status).toBe(
      VideoProcessingStatus.READY,
    );
  }, 40000);
});
