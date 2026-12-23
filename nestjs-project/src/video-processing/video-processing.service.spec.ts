import type { Repository } from 'typeorm';
import type { StorageService } from '../storage/storage.service';
import { makeUploadingVideo } from '../test/video-fixtures';
import {
  Video,
  VideoFailureReason,
  VideoProcessingStatus,
} from '../videos/entities/video.entity';
import { MediaProbeService, UnreadableMediaError } from './media-probe.service';
import type { ThumbnailService } from './thumbnail.service';
import {
  thumbnailKeyFor,
  VideoProcessingService,
} from './video-processing.service';

describe('VideoProcessingService', () => {
  const videos = {
    findOneBy: jest.fn(),
    update: jest.fn(),
    existsBy: jest.fn(),
    manager: { transaction: jest.fn() },
  };
  const manager = { update: jest.fn() };
  const storage = {
    signGetUrl: jest.fn(),
    putObject: jest.fn(),
    deleteObject: jest.fn(),
  };
  const probe = { probe: jest.fn() };
  const thumbnail = { extract: jest.fn() };
  const service = new VideoProcessingService(
    videos as unknown as Repository<Video>,
    storage as unknown as StorageService,
    probe as unknown as MediaProbeService,
    thumbnail as unknown as ThumbnailService,
  );
  const processingVideo = makeUploadingVideo({
    processing_status: VideoProcessingStatus.PROCESSING,
  });

  beforeEach(() => {
    jest.resetAllMocks();
    videos.findOneBy.mockResolvedValue(processingVideo);
    videos.manager.transaction.mockImplementation(
      (work: (m: typeof manager) => Promise<void>) => work(manager),
    );
    manager.update.mockResolvedValue({ affected: 1 });
    storage.signGetUrl.mockResolvedValue({ url: 'http://storage/original' });
  });

  it.each([
    VideoProcessingStatus.UPLOADING,
    VideoProcessingStatus.READY,
    VideoProcessingStatus.FAILED,
    null,
  ])(
    'should do nothing when the video status is %s (null: gone)',
    async (processing_status) => {
      videos.findOneBy.mockResolvedValue(
        processing_status && makeUploadingVideo({ processing_status }),
      );

      await service.process('video-id');

      expect(storage.signGetUrl).not.toHaveBeenCalled();
      expect(videos.update).not.toHaveBeenCalled();
    },
  );

  it.each([
    [
      'a format that is not accepted',
      () =>
        probe.probe.mockResolvedValue({
          container: 'mov',
          videoCodec: 'h264',
          audioCodec: 'aac',
        }),
    ],
    [
      'a file that is not media',
      () =>
        probe.probe.mockRejectedValue(new UnreadableMediaError(new Error())),
    ],
  ])('should fail the video and remove %s', async (_, arrange) => {
    arrange();

    await service.process('video-id');

    expect(manager.update).toHaveBeenCalledWith(
      Video,
      { id: 'video-id', processing_status: VideoProcessingStatus.PROCESSING },
      {
        processing_status: VideoProcessingStatus.FAILED,
        failure_reason: VideoFailureReason.UNSUPPORTED_FORMAT,
      },
    );
    expect(storage.deleteObject).toHaveBeenCalledWith(
      processingVideo.storage_key,
    );
    expect(thumbnail.extract).not.toHaveBeenCalled();
  });

  it('should keep the file when the video left processing meanwhile', async () => {
    probe.probe.mockResolvedValue({ container: 'mov' });
    manager.update.mockResolvedValue({ affected: 0 });

    await service.process('video-id');

    expect(storage.deleteObject).not.toHaveBeenCalled();
  });

  it('should let other errors through, to be tried again', async () => {
    probe.probe.mockRejectedValue(new Error('storage is down'));

    await expect(service.process('video-id')).rejects.toThrow(
      'storage is down',
    );
    expect(videos.manager.transaction).not.toHaveBeenCalled();
    expect(storage.deleteObject).not.toHaveBeenCalled();
  });

  describe('markAsFailed', () => {
    const thumbnailKey = thumbnailKeyFor('video-id');

    it('should remove the thumbnail of a failed video, after the status', async () => {
      videos.existsBy.mockResolvedValue(true);

      await service.markAsFailed('video-id');

      expect(videos.update).toHaveBeenCalledWith(
        { id: 'video-id', processing_status: VideoProcessingStatus.PROCESSING },
        {
          processing_status: VideoProcessingStatus.FAILED,
          failure_reason: VideoFailureReason.PROCESSING_ERROR,
        },
      );
      expect(storage.deleteObject).toHaveBeenCalledWith(thumbnailKey);
      expect(videos.update.mock.invocationCallOrder[0]).toBeLessThan(
        storage.deleteObject.mock.invocationCallOrder[0],
      );
    });

    // `ready`, `processing` and a missing video all fail this check
    it('should remove nothing when the video is not failed', async () => {
      videos.existsBy.mockResolvedValue(false);

      await service.markAsFailed('video-id');

      expect(videos.existsBy).toHaveBeenCalledWith({
        id: 'video-id',
        processing_status: VideoProcessingStatus.FAILED,
      });
      expect(storage.deleteObject).not.toHaveBeenCalled();
    });

    it('should let a removal failure through, to be tried again', async () => {
      videos.existsBy.mockResolvedValue(true);
      storage.deleteObject.mockRejectedValue(new Error('storage is down'));

      await expect(service.markAsFailed('video-id')).rejects.toThrow(
        'storage is down',
      );
    });
  });
});
