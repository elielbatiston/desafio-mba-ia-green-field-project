import { TestingModule } from '@nestjs/testing';
import { randomBytes } from 'node:crypto';
import { PgBoss } from 'pg-boss';
import { DataSource } from 'typeorm';
import {
  InvalidUploadPartsException,
  UploadNotInProgressException,
} from '../common/exceptions/domain.exception';
import { QUEUES } from '../queue/queue.constants';
import { QueueService } from '../queue/queue.service';
import { type CompletedPart, StorageService } from '../storage/storage.service';
import { dropQueueSchema } from '../test/create-queue-testing-module';
import { cleanAllTables } from '../test/create-test-data-source';
import {
  createTestBucket,
  createVideosTestingModule,
} from '../test/create-videos-testing-module';
import { MIN_PART_BYTES, putPart } from '../test/put-part';
import { createOwner } from '../test/video-fixtures';
import { Video, VideoProcessingStatus } from './entities/video.entity';
import { VideoUploadsService } from './video-uploads.service';

const QUEUE_TEST_SCHEMA = 'pgboss_completion_test';
const FIRST_PART = randomBytes(MIN_PART_BYTES);
const LAST_PART = randomBytes(1024);
const SIZE = FIRST_PART.length + LAST_PART.length;

describe('VideoUploadsService completion (integration)', () => {
  let module: TestingModule;
  let dataSource: DataSource;
  let storage: StorageService;
  let queue: QueueService;
  let boss: PgBoss;
  let service: VideoUploadsService;
  let userId: string;

  const initiate = async () => {
    const { video } = await service.initiate(userId, {
      filename: 'movie.mp4',
      contentType: 'video/mp4',
      sizeBytes: SIZE,
    });
    // Splits a small file in two, instead of uploading more than 64 MiB
    await dataSource
      .getRepository(Video)
      .update({ id: video.id }, { part_size_bytes: FIRST_PART.length });
    return video;
  };

  const sendPart = async (
    publicId: string,
    partNumber: number,
    body: Buffer,
  ): Promise<CompletedPart> => {
    const { parts } = await service.signParts(userId, publicId, [partNumber]);
    return { partNumber, etag: await putPart(parts[0].url, body) };
  };

  const sendBothParts = async (publicId: string) => [
    await sendPart(publicId, 1, FIRST_PART),
    await sendPart(publicId, 2, LAST_PART),
  ];

  const findVideo = (publicId: string) =>
    dataSource.getRepository(Video).findOneOrFail({
      where: { public_id: publicId },
      select: {
        id: true,
        storage_key: true,
        upload_id: true,
        processing_status: true,
      },
    });

  const fetchJobs = async () => {
    const jobs = await boss.fetch(QUEUES.VIDEO_PROCESSING, { batchSize: 10 });
    return jobs.map((job) => job.data);
  };

  beforeAll(async () => {
    const config = await createTestBucket('streamtube-test-upload-completion');
    module = await createVideosTestingModule(QUEUE_TEST_SCHEMA, config);
    dataSource = module.get(DataSource);
    storage = module.get(StorageService);
    queue = module.get(QueueService);
    boss = module.get(PgBoss);
    service = module.get(VideoUploadsService);
  }, 30000);

  afterAll(async () => {
    await cleanAllTables(dataSource);
    await dropQueueSchema(dataSource, QUEUE_TEST_SCHEMA);
    await module.close();
  });

  beforeEach(async () => {
    await cleanAllTables(dataSource);
    await boss.deleteAllJobs();
    ({ userId } = await createOwner(dataSource));
  });

  it('should move the video to processing with exactly one job', async () => {
    const { public_id } = await initiate();
    const parts = await sendBothParts(public_id);

    await service.complete(userId, public_id, parts);

    const video = await findVideo(public_id);
    expect(video.processing_status).toBe(VideoProcessingStatus.PROCESSING);
    expect(video.upload_id).toBeNull();
    expect(await storage.getObjectSize(video.storage_key)).toBe(SIZE);
    expect(await fetchJobs()).toEqual([{ video_id: video.id }]);
    await storage.deleteObject(video.storage_key);
  });

  it('should accept the upload again after a missing part is sent', async () => {
    const { public_id } = await initiate();
    const first = await sendPart(public_id, 1, FIRST_PART);

    await expect(service.complete(userId, public_id, [first])).rejects.toThrow(
      InvalidUploadPartsException,
    );
    const second = await sendPart(public_id, 2, LAST_PART);
    await service.complete(userId, public_id, [first, second]);

    const video = await findVideo(public_id);
    expect(video.processing_status).toBe(VideoProcessingStatus.PROCESSING);
    await storage.deleteObject(video.storage_key);
  });

  it('should reject a part too small for the storage, and accept it resent', async () => {
    const { public_id } = await initiate();
    // Swapped: the sizes still add up, but the storage only takes a small last part
    const swapped = [
      await sendPart(public_id, 1, LAST_PART),
      await sendPart(public_id, 2, FIRST_PART),
    ];

    await expect(service.complete(userId, public_id, swapped)).rejects.toThrow(
      InvalidUploadPartsException,
    );
    await service.complete(userId, public_id, await sendBothParts(public_id));

    const video = await findVideo(public_id);
    expect(video.processing_status).toBe(VideoProcessingStatus.PROCESSING);
    await storage.deleteObject(video.storage_key);
  });

  it('should keep the video uploading if publishing fails, and allow a retry', async () => {
    const { public_id } = await initiate();
    const parts = await sendBothParts(public_id);
    // A second instance publishes for real while the injected one is spied on
    const publisher = new QueueService(boss);
    // Fails after the job was inserted, so that the rollback has to remove it
    const enqueue = jest
      .spyOn(queue, 'enqueue')
      .mockImplementationOnce(async (...args) => {
        await publisher.enqueue(...args);
        throw new Error('queue down');
      });

    await expect(service.complete(userId, public_id, parts)).rejects.toThrow(
      'queue down',
    );
    const pending = await findVideo(public_id);
    expect(pending.processing_status).toBe(VideoProcessingStatus.UPLOADING);
    expect(pending.upload_id).not.toBeNull();
    expect(await fetchJobs()).toEqual([]);
    // The storage closed the upload before the database rolled back
    await expect(service.listParts(userId, public_id)).resolves.toMatchObject({
      parts: [],
      fileAssembled: true,
    });

    await service.complete(userId, public_id, parts);

    const video = await findVideo(public_id);
    expect(video.processing_status).toBe(VideoProcessingStatus.PROCESSING);
    expect(await fetchJobs()).toEqual([{ video_id: video.id }]);
    enqueue.mockRestore();
    await storage.deleteObject(video.storage_key);
  });

  it('should not report a closed upload without its file as assembled', async () => {
    const { public_id } = await initiate();
    const { storage_key, upload_id } = await findVideo(public_id);
    await storage.abortMultipartUpload(storage_key, upload_id!);

    await expect(service.listParts(userId, public_id)).rejects.toThrow(
      UploadNotInProgressException,
    );
  });

  it('should publish one job for two simultaneous completions', async () => {
    const { public_id } = await initiate();
    const parts = await sendBothParts(public_id);

    const results = await Promise.allSettled([
      service.complete(userId, public_id, parts),
      service.complete(userId, public_id, parts),
    ]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const [rejected] = results.filter((r) => r.status === 'rejected');
    expect(rejected.reason).toBeInstanceOf(UploadNotInProgressException);
    const video = await findVideo(public_id);
    expect(await fetchJobs()).toEqual([{ video_id: video.id }]);
    await storage.deleteObject(video.storage_key);
  });
});
