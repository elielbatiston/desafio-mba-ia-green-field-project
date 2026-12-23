import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  VideoNotFoundException,
  VideoNotReadyException,
} from '../common/exceptions/domain.exception';
import { SIGNED_URL_TTL_SECONDS } from '../storage/storage.constants';
import { StorageService } from '../storage/storage.service';
import { makeUploadingVideo } from '../test/video-fixtures';
import { Video, VideoProcessingStatus } from './entities/video.entity';
import { VideosService } from './videos.service';

const SIGNED = { url: 'http://storage/signed', expiresAt: new Date() };

describe('VideosService', () => {
  let service: VideosService;
  const query = {
    innerJoin: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    addSelect: jest.fn().mockReturnThis(),
    getOne: jest.fn(),
  };
  const storage = { signGetUrl: jest.fn() };

  const givenVideo = (overrides: Partial<Video> = {}) => {
    const video = makeUploadingVideo({
      processing_status: VideoProcessingStatus.READY,
      content_type: 'video/webm',
      original_filename: 'movie.webm',
      thumbnail_key: 'videos/video-id/thumbnail.jpg',
      ...overrides,
    });
    query.getOne.mockResolvedValue(video);
    return video;
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    storage.signGetUrl.mockResolvedValue(SIGNED);
    const module = await Test.createTestingModule({
      providers: [
        VideosService,
        {
          provide: getRepositoryToken(Video),
          useValue: { createQueryBuilder: () => query },
        },
        { provide: StorageService, useValue: storage },
      ],
    }).compile();
    service = module.get(VideosService);
  });

  describe('getDetails', () => {
    it('should return the video with its thumbnail signed for 1 hour', async () => {
      const video = givenVideo();

      const details = await service.getDetails('abcdefghijk', 'user-id');

      expect(details).toEqual({ video, thumbnailUrl: SIGNED.url });
      expect(storage.signGetUrl).toHaveBeenCalledWith(video.thumbnail_key, {
        expiresInSeconds: SIGNED_URL_TTL_SECONDS.THUMBNAIL,
        audience: 'public',
      });
    });

    it('should return a null thumbnail URL while there is none', async () => {
      givenVideo({
        processing_status: VideoProcessingStatus.PROCESSING,
        thumbnail_key: null,
      });

      const details = await service.getDetails('abcdefghijk', 'user-id');

      expect(details.thumbnailUrl).toBeNull();
      expect(storage.signGetUrl).not.toHaveBeenCalled();
    });
  });

  it('should sign playback for 6 hours with the detected content type', async () => {
    const video = givenVideo();

    await expect(
      service.getPlaybackUrl('abcdefghijk', 'user-id'),
    ).resolves.toBe(SIGNED);
    expect(storage.signGetUrl).toHaveBeenCalledWith(video.storage_key, {
      expiresInSeconds: SIGNED_URL_TTL_SECONDS.PLAYBACK,
      audience: 'public',
      contentType: 'video/webm',
    });
  });

  it('should sign download for 1 hour with the detected type and original filename', async () => {
    const video = givenVideo();

    await expect(
      service.getDownloadUrl('abcdefghijk', 'user-id'),
    ).resolves.toBe(SIGNED);
    expect(storage.signGetUrl).toHaveBeenCalledWith(video.storage_key, {
      expiresInSeconds: SIGNED_URL_TTL_SECONDS.DOWNLOAD,
      audience: 'public',
      contentType: 'video/webm',
      downloadFilename: 'movie.webm',
    });
  });

  it.each(['getPlaybackUrl', 'getDownloadUrl'] as const)(
    'should not sign anything in %s when the video is not ready',
    async (method) => {
      givenVideo({ processing_status: VideoProcessingStatus.PROCESSING });

      await expect(service[method]('abcdefghijk', 'user-id')).rejects.toThrow(
        VideoNotReadyException,
      );
      expect(storage.signGetUrl).not.toHaveBeenCalled();
    },
  );

  it.each(['getDetails', 'getPlaybackUrl', 'getDownloadUrl'] as const)(
    'should report %s of a video not owned as not found',
    async (method) => {
      query.getOne.mockResolvedValue(null);

      await expect(service[method]('abcdefghijk', 'user-id')).rejects.toThrow(
        VideoNotFoundException,
      );
      expect(storage.signGetUrl).not.toHaveBeenCalled();
    },
  );
});
