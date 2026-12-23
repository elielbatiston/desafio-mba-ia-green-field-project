import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerStorage, ThrottlerStorageService } from '@nestjs/throttler';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource, Repository } from 'typeorm';
import { AppModule } from '../src/app.module';
import { AuthService } from '../src/auth/auth.service';
import { DomainExceptionFilter } from '../src/common/filters/domain-exception.filter';
import { ValidationExceptionFilter } from '../src/common/filters/validation-exception.filter';
import storageConfig from '../src/config/storage.config';
import { MailService } from '../src/mail/mail.service';
import { cleanAllTables } from '../src/test/create-test-data-source';
import { createTestBucket } from '../src/test/create-videos-testing-module';
import { putPart } from '../src/test/put-part';
import { Video } from '../src/videos/entities/video.entity';

const UNKNOWN_PUBLIC_ID = 'AAAAAAAAAAA';

/** Union of the fields these scenarios read from any response. */
interface ResponseBody {
  access_token: string;
  error: string;
  public_id: string;
  processing_status: string;
  publication_status: string;
  part_size_bytes: number;
  part_count: number;
  upload_expires_at: string;
  parts: { part_number: number; url: string }[];
}

const bodyOf = (res: { body: unknown }) => res.body as ResponseBody;

describe('video-uploads', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let videos: Repository<Video>;
  let throttlerStorage: ThrottlerStorageService;
  let token: string;

  const http = () => request(app.getHttpServer());
  const bearer = (value: string) => `Bearer ${value}`;
  const validUpload = {
    filename: 'aula.mp4',
    content_type: 'video/mp4',
    size_bytes: 1024,
  };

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

  const initiate = (accessToken: string, body: object = validUpload) =>
    http().post('/videos').set('Authorization', bearer(accessToken)).send(body);

  async function startUpload(): Promise<string> {
    const res = await initiate(token).expect(201);
    return bodyOf(res).public_id;
  }

  /** `upload_id` is not selected by default. */
  const findUploadState = (publicId: string) =>
    videos.findOneOrFail({
      where: { public_id: publicId },
      select: { id: true, processing_status: true, upload_id: true },
    });

  /** The four routes of an existing upload, with valid bodies. */
  const uploadRoutes = (publicId: string) => [
    () =>
      http()
        .post(`/videos/${publicId}/upload/parts`)
        .send({ part_numbers: [1] }),
    () => http().get(`/videos/${publicId}/upload/parts`),
    () =>
      http()
        .post(`/videos/${publicId}/upload/complete`)
        .send({ parts: [{ part_number: 1, etag: '"etag"' }] }),
    () => http().delete(`/videos/${publicId}/upload`),
  ];

  beforeAll(async () => {
    const storage = await createTestBucket(storageConfig().bucket);

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(storageConfig.KEY)
      .useValue(storage)
      .compile();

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
  });

  // 1. Início do Upload

  it('creates-draft-and-starts-upload', async () => {
    const res = await initiate(token).expect(201);

    expect(bodyOf(res).public_id).toMatch(/^[A-Za-z0-9_-]{11}$/);
    expect(bodyOf(res).processing_status).toBe('uploading');
    expect(bodyOf(res).publication_status).toBe('draft');
    expect(bodyOf(res).part_size_bytes).toBe(67108864);
    expect(bodyOf(res).part_count).toBe(1);
    expect(new Date(bodyOf(res).upload_expires_at).getTime()).toBeGreaterThan(
      Date.now(),
    );
    expect(res.body).not.toHaveProperty('id');
    expect(res.body).not.toHaveProperty('storage_key');
    expect(res.body).not.toHaveProperty('upload_id');

    const video = await videos.findOne({
      where: { public_id: bodyOf(res).public_id },
      relations: { channel: { user: true } },
    });
    expect(video?.channel.user.email).toBe('owner@example.com');
  });

  it('rejects-file-larger-than-10gb', async () => {
    const res = await initiate(token, {
      ...validUpload,
      size_bytes: 10737418241,
    }).expect(400);

    expect(bodyOf(res).error).toBe('VALIDATION_ERROR');
    expect(await videos.count()).toBe(0);
  });

  it('rejects-unsupported-content-type', async () => {
    const res = await initiate(token, {
      ...validUpload,
      content_type: 'video/quicktime',
    }).expect(400);

    expect(bodyOf(res).error).toBe('VALIDATION_ERROR');
    expect(await videos.count()).toBe(0);
  });

  // 2. Assinatura de Partes

  it('rejects-more-than-100-part-numbers', async () => {
    const publicId = await startUpload();

    const res = await http()
      .post(`/videos/${publicId}/upload/parts`)
      .set('Authorization', bearer(token))
      .send({ part_numbers: Array.from({ length: 101 }, (_, i) => i + 1) })
      .expect(400);

    expect(bodyOf(res).error).toBe('VALIDATION_ERROR');
  });

  // 3. Conclusão do Upload

  it('completes-upload-and-starts-processing', async () => {
    const publicId = await startUpload();

    const signed = await http()
      .post(`/videos/${publicId}/upload/parts`)
      .set('Authorization', bearer(token))
      .send({ part_numbers: [1] })
      .expect(200);
    const anyUrl: unknown = expect.any(String);
    expect(bodyOf(signed).parts).toEqual([{ part_number: 1, url: anyUrl }]);

    const etag = await putPart(bodyOf(signed).parts[0].url, Buffer.alloc(1024));
    expect(etag).toBeTruthy();

    const listed = await http()
      .get(`/videos/${publicId}/upload/parts`)
      .set('Authorization', bearer(token))
      .expect(200);
    expect(bodyOf(listed).parts).toEqual([
      { part_number: 1, etag, size_bytes: 1024 },
    ]);

    const completed = await http()
      .post(`/videos/${publicId}/upload/complete`)
      .set('Authorization', bearer(token))
      .send({ parts: [{ part_number: 1, etag }] })
      .expect(202);
    expect(completed.body).toEqual({
      public_id: publicId,
      processing_status: 'processing',
    });

    const video = await findUploadState(publicId);
    expect(video.processing_status).not.toBe('uploading');
    expect(video.upload_id).toBeNull();
  });

  it('rejects-empty-parts-list', async () => {
    const publicId = await startUpload();

    const res = await http()
      .post(`/videos/${publicId}/upload/complete`)
      .set('Authorization', bearer(token))
      .send({ parts: [] })
      .expect(400);

    expect(bodyOf(res).error).toBe('VALIDATION_ERROR');
    const video = await findUploadState(publicId);
    expect(video.processing_status).toBe('uploading');
    expect(video.upload_id).not.toBeNull();
  });

  // 4. Cancelamento do Upload

  it('cancels-upload-and-returns-404-on-repeat', async () => {
    const publicId = await startUpload();
    const cancel = () =>
      http()
        .delete(`/videos/${publicId}/upload`)
        .set('Authorization', bearer(token));

    const res = await cancel().expect(204);
    expect(res.text).toBe('');
    expect(await videos.existsBy({ public_id: publicId })).toBe(false);

    const repeated = await cancel().expect(404);
    expect(bodyOf(repeated).error).toBe('VIDEO_NOT_FOUND');
  });

  // 5. Controle de Acesso

  it('hides-video-from-non-owner', async () => {
    const publicId = await startUpload();
    const other = await authenticate('other@example.com');
    const unknown = uploadRoutes(UNKNOWN_PUBLIC_ID);

    for (const [index, call] of uploadRoutes(publicId).entries()) {
      const foreign = await call().set('Authorization', bearer(other));
      const missing = await unknown[index]().set(
        'Authorization',
        bearer(other),
      );

      expect(foreign.status).toBe(404);
      expect(bodyOf(foreign).error).toBe('VIDEO_NOT_FOUND');
      expect(missing.status).toBe(foreign.status);
      expect(missing.body).toEqual(foreign.body);
    }

    const video = await videos.findOneByOrFail({ public_id: publicId });
    expect(video.processing_status).toBe('uploading');
  });

  it('rejects-requests-without-token', async () => {
    await http().post('/videos').send(validUpload).expect(401);
    for (const call of uploadRoutes(UNKNOWN_PUBLIC_ID)) {
      await call().expect(401);
    }
  });

  // 6. Limite de Requisições

  it('limits-requests-per-user-not-per-ip', async () => {
    const other = await authenticate('other@example.com');
    for (let call = 0; call < 10; call++) {
      await initiate(token).expect(201);
    }

    await initiate(token).expect(429);
    await initiate(other).expect(201);
  });
});
