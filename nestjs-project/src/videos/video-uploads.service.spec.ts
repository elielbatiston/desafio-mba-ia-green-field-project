import { Logger } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import {
  InvalidUploadPartsException,
  UploadExpiredException,
  UploadNotInProgressException,
} from '../common/exceptions/domain.exception';
import { uniqueViolation } from '../test/pg-errors';
import { Video, VideoProcessingStatus } from './entities/video.entity';
import { VideoUploadsService } from './video-uploads.service';

function makeVideo(overrides: Partial<Video> = {}): Video {
  return Object.assign(new Video(), {
    id: 'video-id',
    public_id: 'abcdefghijk',
    processing_status: VideoProcessingStatus.UPLOADING,
    size_bytes: 100,
    part_size_bytes: 40,
    storage_key: 'videos/video-id/original',
    upload_id: 'upload-id',
    upload_expires_at: new Date(Date.now() + 60_000),
    ...overrides,
  });
}

describe('VideoUploadsService', () => {
  const videos = {
    create: jest.fn(),
    insert: jest.fn(),
    delete: jest.fn(),
  };
  const videosService = { findOwned: jest.fn() };
  const channelsService = { findByUserId: jest.fn() };
  const storage = {
    createMultipartUpload: jest.fn(),
    signUploadParts: jest.fn(),
    listParts: jest.fn(),
    abortMultipartUpload: jest.fn(),
    discardUpload: jest.fn(),
  };
  const service = new VideoUploadsService(
    videos as never,
    videosService as never,
    channelsService as never,
    storage as never,
  );
  const input = {
    filename: 'movie.mp4',
    contentType: 'video/mp4',
    sizeBytes: 100,
  };

  beforeEach(() => {
    jest.resetAllMocks();
    videos.create.mockImplementation((draft: Partial<Video>) => draft);
    channelsService.findByUserId.mockResolvedValue({ id: 'channel-id' });
    storage.createMultipartUpload.mockResolvedValue('upload-id');
    storage.abortMultipartUpload.mockResolvedValue(undefined);
    videos.delete.mockResolvedValue({ affected: 1 });
  });

  describe('initiate', () => {
    it('should retry with another public_id on collision', async () => {
      videos.insert
        .mockRejectedValueOnce(uniqueViolation('public_id'))
        .mockResolvedValueOnce(undefined);

      const { video } = await service.initiate('user-id', input);

      expect(videos.insert).toHaveBeenCalledTimes(2);
      const [[first], [second]] = videos.insert.mock.calls as [Video][];
      expect(second.public_id).not.toBe(first.public_id);
      expect(video.public_id).toBe(second.public_id);
      expect(storage.createMultipartUpload).toHaveBeenCalledTimes(1);
      expect(storage.abortMultipartUpload).not.toHaveBeenCalled();
    });

    it('should give up and abort after repeated collisions', async () => {
      videos.insert.mockRejectedValue(uniqueViolation('public_id'));

      await expect(service.initiate('user-id', input)).rejects.toThrow(
        QueryFailedError,
      );
      expect(videos.insert).toHaveBeenCalledTimes(5);
      expect(storage.abortMultipartUpload).toHaveBeenCalledTimes(1);
    });

    it('should abort the multipart upload when the insert fails', async () => {
      videos.insert.mockRejectedValue(new Error('connection lost'));

      await expect(service.initiate('user-id', input)).rejects.toThrow(
        'connection lost',
      );
      expect(videos.insert).toHaveBeenCalledTimes(1);
      expect(storage.abortMultipartUpload).toHaveBeenCalledWith(
        expect.stringMatching(/^videos\/.+\/original$/),
        'upload-id',
      );
    });

    it('should report the insert error even if the abort fails', async () => {
      const logError = jest.spyOn(Logger.prototype, 'error');
      logError.mockImplementation(() => undefined);
      videos.insert.mockRejectedValue(new Error('connection lost'));
      storage.abortMultipartUpload.mockRejectedValue(new Error('storage down'));

      await expect(service.initiate('user-id', input)).rejects.toThrow(
        'connection lost',
      );
      expect(logError).toHaveBeenCalled();
      logError.mockRestore();
    });
  });

  describe('state and deadline', () => {
    const operations = {
      signParts: () => service.signParts('user-id', 'abcdefghijk', [1]),
      listParts: () => service.listParts('user-id', 'abcdefghijk'),
      cancel: () => service.cancel('user-id', 'abcdefghijk'),
    };

    it.each(Object.keys(operations) as (keyof typeof operations)[])(
      '%s should reject a video that is not uploading',
      async (operation) => {
        videosService.findOwned.mockResolvedValue(
          makeVideo({ processing_status: VideoProcessingStatus.PROCESSING }),
        );

        await expect(operations[operation]()).rejects.toThrow(
          UploadNotInProgressException,
        );
        expect(videos.delete).not.toHaveBeenCalled();
      },
    );

    it.each(['signParts', 'listParts'] as const)(
      '%s should reject an expired upload',
      async (operation) => {
        videosService.findOwned.mockResolvedValue(
          makeVideo({ upload_expires_at: new Date(Date.now() - 1) }),
        );

        await expect(operations[operation]()).rejects.toThrow(
          UploadExpiredException,
        );
      },
    );

    it('cancel should work after the deadline', async () => {
      videosService.findOwned.mockResolvedValue(
        makeVideo({ upload_expires_at: new Date(Date.now() - 1) }),
      );

      await operations.cancel();

      expect(storage.discardUpload).toHaveBeenCalledWith(
        'videos/video-id/original',
        'upload-id',
      );
    });

    it('signParts should reject a part number above the part count', async () => {
      videosService.findOwned.mockResolvedValue(makeVideo());

      await expect(
        service.signParts('user-id', 'abcdefghijk', [1, 4]),
      ).rejects.toThrow(InvalidUploadPartsException);
      expect(storage.signUploadParts).not.toHaveBeenCalled();
    });

    it('cancel should not abort when the status changed meanwhile', async () => {
      videosService.findOwned.mockResolvedValue(makeVideo());
      videos.delete.mockResolvedValue({ affected: 0 });

      await expect(operations.cancel()).rejects.toThrow(
        UploadNotInProgressException,
      );
      expect(storage.discardUpload).not.toHaveBeenCalled();
    });
  });
});
