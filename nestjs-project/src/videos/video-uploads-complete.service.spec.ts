import {
  InvalidUploadPartsException,
  UploadExpiredException,
  UploadNotInProgressException,
} from '../common/exceptions/domain.exception';
import { QUEUES } from '../queue/queue.constants';
import { UploadNotFoundError } from '../storage/storage.errors';
import { makeUploadingVideo } from '../test/video-fixtures';
import { Video, VideoProcessingStatus } from './entities/video.entity';
import { VideoUploadsService } from './video-uploads.service';

const KEY = 'videos/video-id/original';
const stored = [
  { partNumber: 1, etag: '"a"', size: 60 },
  { partNumber: 2, etag: '"b"', size: 40 },
];
const informed = stored.map(({ partNumber, etag }) => ({ partNumber, etag }));

describe('VideoUploadsService (completion)', () => {
  const manager = { update: jest.fn() };
  const videos = { manager: { transaction: jest.fn() } };
  const videosService = { findOwned: jest.fn() };
  const storage = {
    listParts: jest.fn(),
    completeMultipartUpload: jest.fn(),
    getObjectSize: jest.fn(),
  };
  const queue = { enqueue: jest.fn() };
  const service = new VideoUploadsService(
    videos as never,
    videosService as never,
    {} as never,
    storage as never,
    queue as never,
  );

  const complete = (parts = informed) =>
    service.complete('user-id', 'abcdefghijk', parts);

  beforeEach(() => {
    jest.resetAllMocks();
    videos.manager.transaction.mockImplementation(
      (run: (m: typeof manager) => Promise<void>) => run(manager),
    );
    manager.update.mockResolvedValue({ affected: 1 });
    videosService.findOwned.mockResolvedValue(
      makeUploadingVideo({ part_size_bytes: 60 }),
    );
    storage.listParts.mockResolvedValue(stored);
  });

  it('should close the upload, then update and enqueue in one transaction', async () => {
    const video = await complete();

    expect(video.processing_status).toBe(VideoProcessingStatus.PROCESSING);
    expect(storage.completeMultipartUpload).toHaveBeenCalledWith(
      KEY,
      'upload-id',
      informed,
    );
    expect(manager.update).toHaveBeenCalledWith(
      Video,
      { id: 'video-id', processing_status: VideoProcessingStatus.UPLOADING },
      {
        processing_status: VideoProcessingStatus.PROCESSING,
        upload_id: null,
      },
    );
    expect(queue.enqueue).toHaveBeenCalledWith(
      QUEUES.VIDEO_PROCESSING,
      { video_id: 'video-id' },
      manager,
    );
  });

  it.each([
    ['a missing part', [informed[0]], stored],
    ['a part that was not stored', informed, [stored[0]]],
    ['a repeated part', [informed[0], informed[0]], stored],
    ['a different etag', [informed[0], { partNumber: 2, etag: '"x"' }], stored],
    ['a size that does not add up', informed, [stored[0], stored[0]]],
    [
      'a total below the file size',
      informed,
      [stored[0], { ...stored[1], size: 39 }],
    ],
    [
      'a part below the agreed size that is not the last',
      informed,
      [
        { ...stored[0], size: 40 },
        { ...stored[1], size: 60 },
      ],
    ],
    [
      'a part above the agreed size that is not the last',
      informed,
      [
        { ...stored[0], size: 70 },
        { ...stored[1], size: 30 },
      ],
    ],
  ])('should reject %s and keep the upload open', async (_, parts, onStore) => {
    storage.listParts.mockResolvedValue(onStore);

    await expect(complete(parts)).rejects.toThrow(InvalidUploadPartsException);
    expect(storage.completeMultipartUpload).not.toHaveBeenCalled();
    expect(videos.manager.transaction).not.toHaveBeenCalled();
  });

  it.each(['listParts', 'completeMultipartUpload'] as const)(
    'should proceed when %s finds no upload but the object is there',
    async (operation) => {
      storage[operation].mockRejectedValue(new UploadNotFoundError(KEY));
      storage.getObjectSize.mockResolvedValue(100);

      await complete();

      expect(queue.enqueue).toHaveBeenCalledTimes(1);
    },
  );

  it.each([null, 99])(
    'should not proceed without the upload when the object size is %s',
    async (size) => {
      storage.listParts.mockRejectedValue(new UploadNotFoundError(KEY));
      storage.getObjectSize.mockResolvedValue(size);

      await expect(complete()).rejects.toThrow(UploadNotInProgressException);
      expect(videos.manager.transaction).not.toHaveBeenCalled();
    },
  );

  it('should report other storage failures', async () => {
    storage.completeMultipartUpload.mockRejectedValue(
      new Error('storage down'),
    );

    await expect(complete()).rejects.toThrow('storage down');
    expect(videos.manager.transaction).not.toHaveBeenCalled();
  });

  it('should reject a video that is not uploading', async () => {
    videosService.findOwned.mockResolvedValue(
      makeUploadingVideo({
        processing_status: VideoProcessingStatus.PROCESSING,
      }),
    );

    await expect(complete()).rejects.toThrow(UploadNotInProgressException);
    expect(storage.listParts).not.toHaveBeenCalled();
  });

  it('should reject an expired upload', async () => {
    videosService.findOwned.mockResolvedValue(
      makeUploadingVideo({ upload_expires_at: new Date(Date.now() - 1) }),
    );

    await expect(complete()).rejects.toThrow(UploadExpiredException);
    expect(storage.listParts).not.toHaveBeenCalled();
  });

  it('should not enqueue when the status changed meanwhile', async () => {
    manager.update.mockResolvedValue({ affected: 0 });

    await expect(complete()).rejects.toThrow(UploadNotInProgressException);
    expect(queue.enqueue).not.toHaveBeenCalled();
  });
});
