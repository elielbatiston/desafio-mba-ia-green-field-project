import { TestingModule } from '@nestjs/testing';
import { randomBytes } from 'node:crypto';
import { DataSource } from 'typeorm';
import {
  InvalidUploadPartsException,
  UploadExpiredException,
  VideoNotFoundException,
} from '../common/exceptions/domain.exception';
import { UploadNotFoundError } from '../storage/storage.errors';
import { StorageService } from '../storage/storage.service';
import { dropQueueSchema } from '../test/create-queue-testing-module';
import { cleanAllTables } from '../test/create-test-data-source';
import {
  createTestBucket,
  createVideosTestingModule,
} from '../test/create-videos-testing-module';
import { putPart } from '../test/put-part';
import { createOwner } from '../test/video-fixtures';
import { Video, VideoProcessingStatus } from './entities/video.entity';
import { VideoUploadsService } from './video-uploads.service';

const TEN_GIB = 10 * 1024 ** 3;
const QUEUE_TEST_SCHEMA = 'pgboss_uploads_test';

describe('VideoUploadsService (integration)', () => {
  let module: TestingModule;
  let dataSource: DataSource;
  let storage: StorageService;
  let service: VideoUploadsService;
  let userId: string;

  const initiate = (sizeBytes = TEN_GIB) =>
    service.initiate(userId, {
      filename: 'movie.mp4',
      contentType: 'video/mp4',
      sizeBytes,
    });

  const findDraft = (publicId: string) =>
    dataSource.getRepository(Video).findOne({
      where: { public_id: publicId },
      select: { id: true, storage_key: true, upload_id: true },
    });

  const sendPart = async (
    publicId: string,
    partNumber: number,
    body: Buffer,
  ) => {
    const { parts } = await service.signParts(userId, publicId, [partNumber]);
    return putPart(parts[0].url, body);
  };

  beforeAll(async () => {
    const config = await createTestBucket('streamtube-test-video-uploads');
    module = await createVideosTestingModule(QUEUE_TEST_SCHEMA, config);
    dataSource = module.get(DataSource);
    storage = module.get(StorageService);
    service = module.get(VideoUploadsService);
  });

  afterAll(async () => {
    await cleanAllTables(dataSource);
    await dropQueueSchema(dataSource, QUEUE_TEST_SCHEMA);
    await module.close();
  });

  beforeEach(async () => {
    await cleanAllTables(dataSource);
    ({ userId } = await createOwner(dataSource));
  });

  it('should record a draft with 160 parts of 64 MiB for 10 GiB', async () => {
    const before = Date.now();

    const { video, partCount } = await initiate();

    expect(partCount).toBe(160);
    const saved = await dataSource
      .getRepository(Video)
      .findOneByOrFail({ public_id: video.public_id });
    expect(saved.part_size_bytes).toBe(67108864);
    expect(saved.size_bytes).toBe(TEN_GIB);
    expect(saved.processing_status).toBe(VideoProcessingStatus.UPLOADING);
    expect(saved.storage_key).toBe(`videos/${saved.id}/original`);
    const hours =
      (saved.upload_expires_at.getTime() - before) / (60 * 60 * 1000);
    expect(hours).toBeCloseTo(24, 1);
    await service.cancel(userId, video.public_id);
  });

  it('should leave no multipart open when the insert fails', async () => {
    const create = jest.spyOn(storage, 'createMultipartUpload');

    // content_type is varchar(50), so the insert is rejected by the database
    await expect(
      service.initiate(userId, {
        filename: 'movie.mp4',
        contentType: 'video/'.padEnd(60, 'x'),
        sizeBytes: 10,
      }),
    ).rejects.toThrow(/too long/);

    const [key] = create.mock.calls[0];
    const uploadId = (await create.mock.results[0].value) as string;
    create.mockRestore();
    await expect(storage.listParts(key, uploadId)).rejects.toThrow(
      UploadNotFoundError,
    );
  });

  it('should list exactly the parts already sent', async () => {
    const { video } = await initiate();
    const body = randomBytes(1024);
    const etag = await sendPart(video.public_id, 2, body);

    const progress = await service.listParts(userId, video.public_id);

    expect(progress.parts).toEqual([{ partNumber: 2, etag, size: 1024 }]);
    expect(progress.partCount).toBe(160);
    expect(progress.partSizeBytes).toBe(67108864);
    await service.cancel(userId, video.public_id);
  });

  it('should reject parts above the total and after the deadline', async () => {
    const { video } = await initiate();

    await expect(
      service.signParts(userId, video.public_id, [161]),
    ).rejects.toThrow(InvalidUploadPartsException);

    await dataSource
      .getRepository(Video)
      .update(
        { public_id: video.public_id },
        { upload_expires_at: new Date(Date.now() - 1000) },
      );
    await expect(
      service.signParts(userId, video.public_id, [1]),
    ).rejects.toThrow(UploadExpiredException);
    await service.cancel(userId, video.public_id);
  });

  it('should remove the draft and the parts on cancel', async () => {
    const { video } = await initiate();
    await sendPart(video.public_id, 1, randomBytes(1024));
    const draft = (await findDraft(video.public_id))!;

    await service.cancel(userId, video.public_id);

    expect(await findDraft(video.public_id)).toBeNull();
    await expect(
      storage.listParts(draft.storage_key, draft.upload_id!),
    ).rejects.toThrow(UploadNotFoundError);
    await expect(service.listParts(userId, video.public_id)).rejects.toThrow(
      VideoNotFoundException,
    );
  });
});
