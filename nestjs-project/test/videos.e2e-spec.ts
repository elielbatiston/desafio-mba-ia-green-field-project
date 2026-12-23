import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerStorage, ThrottlerStorageService } from '@nestjs/throttler';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource, DeepPartial, Repository } from 'typeorm';
import { AppModule } from '../src/app.module';
import { AuthService } from '../src/auth/auth.service';
import { Channel } from '../src/channels/entities/channel.entity';
import { DomainExceptionFilter } from '../src/common/filters/domain-exception.filter';
import { ValidationExceptionFilter } from '../src/common/filters/validation-exception.filter';
import { MailService } from '../src/mail/mail.service';
import { cleanAllTables } from '../src/test/create-test-data-source';
import { videoFields } from '../src/test/video-fixtures';
import {
  Video,
  VideoFailureReason,
  VideoProcessingStatus,
} from '../src/videos/entities/video.entity';

const HOUR_MS = 3_600_000;
/** Tolerated distance between the expected expiry and the returned one. */
const EXPIRY_SLACK_MS = 60_000;

const METADATA = {
  duration_seconds: 63.5,
  width: 1920,
  height: 1080,
  video_codec: 'h264',
  audio_codec: 'aac',
  container: 'mp4',
};

/** Union of the fields these scenarios read from any response. */
interface ResponseBody {
  access_token: string;
  error: string;
  size_bytes: number;
  thumbnail_url: string;
  url: string;
  expires_at: string;
}

const bodyOf = (res: { body: unknown }) => res.body as ResponseBody;

describe('videos', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let videos: Repository<Video>;
  let throttlerStorage: ThrottlerStorageService;
  let token: string;
  let channelId: string;

  const http = () => request(app.getHttpServer());
  const get = (path: string, accessToken = token) =>
    http().get(path).set('Authorization', `Bearer ${accessToken}`);

  async function authenticate(email: string): Promise<string> {
    const password = 'password123';
    const { mailService } = app.get<AuthService>(AuthService) as unknown as {
      mailService: MailService;
    };
    let confirmation = '';
    jest
      .spyOn(mailService, 'sendConfirmationEmail')
      .mockImplementationOnce((_email, _name, sentToken) => {
        confirmation = sentToken;
        return Promise.resolve();
      });
    await http().post('/auth/register').send({ email, password });
    await http().get('/auth/confirm-email').query({ token: confirmation });
    const res = await http().post('/auth/login').send({ email, password });
    return bodyOf(res).access_token;
  }

  /** Saves a video of the owner; processing does not run in this suite. */
  async function saveVideo(overrides: DeepPartial<Video>): Promise<string> {
    const fields = videoFields(channelId, overrides);
    await videos.insert(fields);
    return fields.public_id;
  }

  const saveReadyVideo = () =>
    saveVideo({ processing_status: VideoProcessingStatus.READY });

  const routesOf = (publicId: string) => [
    `/videos/${publicId}`,
    `/videos/${publicId}/playback`,
    `/videos/${publicId}/download`,
  ];

  function expectExpiryIn(expiresAt: string, milliseconds: number) {
    expect(expiresAt).toBe(new Date(expiresAt).toISOString());
    const distance = new Date(expiresAt).getTime() - Date.now();
    expect(Math.abs(distance - milliseconds)).toBeLessThan(EXPIRY_SLACK_MS);
  }

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(
      new DomainExceptionFilter(),
      new ValidationExceptionFilter(),
    );
    await app.init();

    dataSource = moduleFixture.get(DataSource);
    videos = dataSource.getRepository(Video);
    throttlerStorage =
      moduleFixture.get<ThrottlerStorageService>(ThrottlerStorage);
  });

  afterAll(async () => {
    await cleanAllTables(dataSource);
    await app.close();
  });

  beforeEach(async () => {
    await cleanAllTables(dataSource);
    throttlerStorage.storage.clear();
    token = await authenticate('owner@example.com');
    const channel = await dataSource
      .getRepository(Channel)
      .findOneByOrFail({ user: { email: 'owner@example.com' } });
    channelId = channel.id;
  });

  // 1. Consulta do Vídeo

  it('returns-ready-video-with-metadata', async () => {
    const publicId = await saveVideo({
      ...METADATA,
      processing_status: VideoProcessingStatus.READY,
      thumbnail_key: 'videos/any/thumbnail.jpg',
    });

    const res = await get(`/videos/${publicId}`).expect(200);

    expect(res.body).toMatchObject({
      ...METADATA,
      processing_status: 'ready',
      failure_reason: null,
    });
    expect(bodyOf(res).size_bytes).toBe(1024);
    expect(new URL(bodyOf(res).thumbnail_url).protocol).toMatch(/^https?:$/);
    expect(res.body).not.toHaveProperty('id');
    expect(res.body).not.toHaveProperty('storage_key');
    expect(res.body).not.toHaveProperty('upload_id');
  });

  it('returns-processing-video-with-null-metadata', async () => {
    const publicId = await saveVideo({
      processing_status: VideoProcessingStatus.PROCESSING,
    });

    const res = await get(`/videos/${publicId}`).expect(200);

    expect(res.body).toHaveProperty('processing_status', 'processing');
    for (const field of [...Object.keys(METADATA), 'thumbnail_url']) {
      expect(res.body).toHaveProperty(field, null);
    }
  });

  it('returns-failed-video-with-reason', async () => {
    const publicId = await saveVideo({
      processing_status: VideoProcessingStatus.FAILED,
      failure_reason: VideoFailureReason.UNSUPPORTED_FORMAT,
    });

    const res = await get(`/videos/${publicId}`).expect(200);

    expect(res.body).toMatchObject({
      processing_status: 'failed',
      failure_reason: 'UNSUPPORTED_FORMAT',
    });
  });

  // 2. Reprodução e Download

  it('returns-playback-url-for-ready-video', async () => {
    const publicId = await saveReadyVideo();

    const res = await get(`/videos/${publicId}/playback`).expect(200);

    expect(new URL(bodyOf(res).url).protocol).toMatch(/^https?:$/);
    expectExpiryIn(bodyOf(res).expires_at, 6 * HOUR_MS);
  });

  it('returns-download-url-for-ready-video', async () => {
    const publicId = await saveReadyVideo();

    const res = await get(`/videos/${publicId}/download`).expect(200);

    expect(new URL(bodyOf(res).url).protocol).toMatch(/^https?:$/);
    expectExpiryIn(bodyOf(res).expires_at, HOUR_MS);
  });

  it('rejects-playback-while-processing', async () => {
    const publicId = await saveVideo({
      processing_status: VideoProcessingStatus.PROCESSING,
    });

    const res = await get(`/videos/${publicId}/playback`).expect(409);

    expect(bodyOf(res).error).toBe('VIDEO_NOT_READY');
    expect(res.body).not.toHaveProperty('url');
  });

  // 3. Controle de Acesso

  it('rejects-requests-without-token', async () => {
    const publicId = await saveReadyVideo();

    for (const path of routesOf(publicId)) {
      await http().get(path).expect(401);
    }
  });

  it('hides-video-from-non-owner', async () => {
    const publicId = await saveReadyVideo();
    const other = await authenticate('other@example.com');

    for (const path of routesOf(publicId)) {
      const res = await get(path, other).expect(404);
      expect(bodyOf(res).error).toBe('VIDEO_NOT_FOUND');
    }
  });
});
