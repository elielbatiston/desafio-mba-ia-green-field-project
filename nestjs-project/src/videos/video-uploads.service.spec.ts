import { Logger } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import {
  InvalidUploadPartsException,
  UploadExpiredException,
  UploadNotInProgressException,
} from '../common/exceptions/domain.exception';
import { UploadNotFoundError } from '../storage/storage.errors';
import { uniqueViolation } from '../test/pg-errors';
import { makeUploadingVideo } from '../test/video-fixtures';
import { Video, VideoProcessingStatus } from './entities/video.entity';
import { VideoUploadsService } from './video-uploads.service';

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
    getObjectSize: jest.fn(),
  };
  const service = new VideoUploadsService(
    videos as never,
    videosService as never,
    channelsService as never,
    storage as never,
    {} as never,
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

  describe('listParts', () => {
    const list = () => service.listParts('user-id', 'abcdefghijk');
    const uploadGone = () =>
      new UploadNotFoundError('videos/video-id/original');

    beforeEach(() => {
      videosService.findOwned.mockResolvedValue(makeUploadingVideo());
    });

    it('should return the parts of an open upload', async () => {
      const parts = [{ partNumber: 1, etag: '"a"', size: 40 }];
      storage.listParts.mockResolvedValue(parts);

      await expect(list()).resolves.toMatchObject({
        parts,
        partCount: 3,
        fileAssembled: false,
      });
      expect(storage.getObjectSize).not.toHaveBeenCalled();
    });

    it('should report the file as assembled when the upload is closed', async () => {
      storage.listParts.mockRejectedValue(uploadGone());
      storage.getObjectSize.mockResolvedValue(100);

      await expect(list()).resolves.toMatchObject({
        parts: [],
        fileAssembled: true,
      });
    });

    it.each([
      ['is missing', null],
      ['has another size', 99],
    ])('should reject a closed upload whose file %s', async (_case, size) => {
      storage.listParts.mockRejectedValue(uploadGone());
      storage.getObjectSize.mockResolvedValue(size);

      await expect(list()).rejects.toThrow(UploadNotInProgressException);
    });

    it('should not hide other storage failures', async () => {
      storage.listParts.mockRejectedValue(new Error('storage down'));

      await expect(list()).rejects.toThrow('storage down');
      expect(storage.getObjectSize).not.toHaveBeenCalled();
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
          makeUploadingVideo({
            processing_status: VideoProcessingStatus.PROCESSING,
          }),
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
          makeUploadingVideo({ upload_expires_at: new Date(Date.now() - 1) }),
        );

        await expect(operations[operation]()).rejects.toThrow(
          UploadExpiredException,
        );
      },
    );

    it('cancel should work after the deadline', async () => {
      videosService.findOwned.mockResolvedValue(
        makeUploadingVideo({ upload_expires_at: new Date(Date.now() - 1) }),
      );

      await operations.cancel();

      expect(storage.discardUpload).toHaveBeenCalledWith(
        'videos/video-id/original',
        'upload-id',
      );
    });

    it('signParts should reject a part number above the part count', async () => {
      videosService.findOwned.mockResolvedValue(makeUploadingVideo());

      await expect(
        service.signParts('user-id', 'abcdefghijk', [1, 4]),
      ).rejects.toThrow(InvalidUploadPartsException);
      expect(storage.signUploadParts).not.toHaveBeenCalled();
    });

    it('cancel should not abort when the status changed meanwhile', async () => {
      videosService.findOwned.mockResolvedValue(makeUploadingVideo());
      videos.delete.mockResolvedValue({ affected: 0 });

      await expect(operations.cancel()).rejects.toThrow(
        UploadNotInProgressException,
      );
      expect(storage.discardUpload).not.toHaveBeenCalled();
    });
  });
});
