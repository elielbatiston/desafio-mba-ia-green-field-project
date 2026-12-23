import { TestingModule } from '@nestjs/testing';
import { DataSource, DeepPartial } from 'typeorm';
import { UploadNotFoundError } from '../storage/storage.errors';
import { StorageService } from '../storage/storage.service';
import { createProcessingTestingModule } from '../test/create-processing-testing-module';
import { dropQueueSchema } from '../test/create-queue-testing-module';
import { cleanAllTables } from '../test/create-test-data-source';
import { putPart } from '../test/put-part';
import { createOwner, videoFields } from '../test/video-fixtures';
import { Video, VideoProcessingStatus } from '../videos/entities/video.entity';
import {
  UPLOAD_CLEANUP_BATCH_SIZE,
  UploadCleanupService,
} from './upload-cleanup.service';

const SCHEMA = 'pgboss_upload_cleanup_service_test';

describe('UploadCleanupService (integration)', () => {
  let module: TestingModule;
  let dataSource: DataSource;
  let storage: StorageService;
  let service: UploadCleanupService;
  let channelId: string;

  const past = () => new Date(Date.now() - 60_000);

  beforeAll(async () => {
    module = await createProcessingTestingModule(
      SCHEMA,
      'upload-cleanup-service-test',
    );
    dataSource = module.get(DataSource);
    storage = module.get(StorageService);
    service = module.get(UploadCleanupService);
  }, 30000);

  beforeEach(async () => {
    await cleanAllTables(dataSource);
    ({ channelId } = await createOwner(dataSource));
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await cleanAllTables(dataSource);
    await dropQueueSchema(dataSource, SCHEMA);
    await module.close();
  });

  /** A draft with an open upload that already holds one part. */
  async function draft(overrides: DeepPartial<Video> = {}) {
    const fields = videoFields(channelId, {
      upload_expires_at: past(),
      ...overrides,
    });
    const uploadId = await storage.createMultipartUpload(
      fields.storage_key,
      'video/mp4',
    );
    const { parts } = await storage.signUploadParts(
      fields.storage_key,
      uploadId,
      [1],
    );
    const etag = await putPart(parts[0].url, Buffer.from('part'));
    const video = await dataSource
      .getRepository(Video)
      .save({ ...fields, upload_id: uploadId });
    return { ...video, upload_id: uploadId, etag };
  }

  const exists = ({ id }: { id: string }) =>
    dataSource.getRepository(Video).existsBy({ id });

  const listParts = (video: { storage_key: string; upload_id: string }) =>
    storage.listParts(video.storage_key, video.upload_id);

  /** For the uploads a test leaves open. */
  async function abort(
    ...videos: { storage_key: string; upload_id: string }[]
  ): Promise<void> {
    for (const video of videos) {
      await storage.abortMultipartUpload(video.storage_key, video.upload_id);
    }
  }

  it('should remove an expired draft and its parts', async () => {
    const expired = await draft();

    await service.removeExpiredUploads();

    expect(await exists(expired)).toBe(false);
    await expect(listParts(expired)).rejects.toThrow(UploadNotFoundError);
  });

  it('should delete the file of an upload closed but never completed', async () => {
    const expired = await draft();
    await storage.completeMultipartUpload(
      expired.storage_key,
      expired.upload_id,
      [{ partNumber: 1, etag: expired.etag }],
    );

    await service.removeExpiredUploads();

    expect(await exists(expired)).toBe(false);
    expect(await storage.getObjectSize(expired.storage_key)).toBeNull();
  });

  it('should leave drafts within the window and finished uploads alone', async () => {
    const kept = [
      await draft({ upload_expires_at: new Date(Date.now() + 60_000) }),
      await draft({ processing_status: VideoProcessingStatus.PROCESSING }),
      await draft({ processing_status: VideoProcessingStatus.READY }),
      await draft({ processing_status: VideoProcessingStatus.FAILED }),
    ];

    await service.removeExpiredUploads();

    for (const video of kept) {
      expect(await exists(video)).toBe(true);
      expect(await listParts(video)).toHaveLength(1);
    }
    await abort(...kept);
  });

  it('should keep a video completed while the cleanup runs', async () => {
    // Relies on drafts being removed one at a time, the oldest first
    const first = await draft({ upload_expires_at: new Date(0) });
    const second = await draft();
    const discard = jest
      .spyOn(storage, 'discardUpload')
      .mockImplementationOnce(async () => {
        await dataSource.getRepository(Video).update(second.id, {
          processing_status: VideoProcessingStatus.PROCESSING,
        });
      });

    await service.removeExpiredUploads();

    expect(await exists(first)).toBe(false);
    expect(await exists(second)).toBe(true);
    expect(discard).toHaveBeenCalledTimes(1);
    await abort(first, second);
  });

  it('should go on when the storage of one video cannot be cleaned', async () => {
    const first = await draft({ upload_expires_at: new Date(0) });
    const second = await draft();
    jest
      .spyOn(storage, 'discardUpload')
      .mockRejectedValueOnce(new Error('storage is down'));

    await service.removeExpiredUploads();

    expect(await exists(first)).toBe(false);
    expect(await exists(second)).toBe(false);
    await expect(listParts(second)).rejects.toThrow(UploadNotFoundError);
    await abort(first);
  });

  it('should remove more drafts than fit in one batch', async () => {
    const total = UPLOAD_CLEANUP_BATCH_SIZE + 1;
    await dataSource.getRepository(Video).insert(
      Array.from({ length: total }, () =>
        videoFields(channelId, {
          upload_id: 'upload-id',
          upload_expires_at: past(),
        }),
      ),
    );
    const discard = jest
      .spyOn(storage, 'discardUpload')
      .mockResolvedValue(undefined);

    await service.removeExpiredUploads();

    expect(await dataSource.getRepository(Video).count()).toBe(0);
    expect(discard).toHaveBeenCalledTimes(total);
  });
});
