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
import { StorageService } from '../src/storage/storage.service';
import { cleanAllTables } from '../src/test/create-test-data-source';
import { createTestBucket } from '../src/test/create-videos-testing-module';
import { putPart } from '../src/test/put-part';
import {
  Video,
  VideoProcessingStatus,
} from '../src/videos/entities/video.entity';

const FILE = Buffer.alloc(1024);

/** Union of the fields these scenarios read from any response. */
interface ResponseBody {
  access_token: string;
  error: string;
  public_id: string;
  upload_expires_at: string;
  parts: { part_number: number; url: string }[];
}

const bodyOf = (res: { body: unknown }) => res.body as ResponseBody;

/** Well formed parts that were never sent to the storage. */
const unsentParts = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    part_number: i + 1,
    etag: '"etag"',
  }));

describe('video-uploads edge cases', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let videos: Repository<Video>;
  let storage: StorageService;
  let throttlerStorage: ThrottlerStorageService;
  let token: string;
  let publicId: string;

  const http = () => request(app.getHttpServer());
  const authorized = (test: request.Test) =>
    test.set('Authorization', `Bearer ${token}`);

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

  const listParts = () =>
    authorized(http().get(`/videos/${publicId}/upload/parts`));

  const complete = (parts: object[]) =>
    authorized(http().post(`/videos/${publicId}/upload/complete`)).send({
      parts,
    });

  /** Signs and sends the only part of the file, returning its `etag`. */
  async function sendPart(): Promise<string> {
    const signed = await authorized(
      http().post(`/videos/${publicId}/upload/parts`),
    )
      .send({ part_numbers: [1] })
      .expect(200);
    return putPart(bodyOf(signed).parts[0].url, FILE);
  }

  /** `storage_key` and `upload_id` are not selected by default. */
  const findUpload = () =>
    videos.findOneOrFail({
      where: { public_id: publicId },
      select: {
        id: true,
        processing_status: true,
        storage_key: true,
        upload_id: true,
      },
    });

  const expectStillUploading = async () => {
    const video = await findUpload();
    expect(video.processing_status).toBe(VideoProcessingStatus.UPLOADING);
    expect(video.upload_id).toBeTruthy();
  };

  beforeAll(async () => {
    const config = await createTestBucket(storageConfig().bucket);

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(storageConfig.KEY)
      .useValue(config)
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
    storage = moduleFixture.get(StorageService);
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
    const res = await authorized(http().post('/videos'))
      .send({
        filename: 'aula.mp4',
        content_type: 'video/mp4',
        size_bytes: FILE.length,
      })
      .expect(201);
    publicId = bodyOf(res).public_id;
  });

  // 1. Limite de Partes na Conclusão

  it('rejects-more-parts-than-the-largest-file-has', async () => {
    const res = await complete(unsentParts(161)).expect(400);

    expect(bodyOf(res).error).toBe('VALIDATION_ERROR');
    await expectStillUploading();
  });

  it('accepts-as-many-parts-as-the-largest-file-has', async () => {
    const res = await complete(unsentParts(160)).expect(422);

    expect(bodyOf(res).error).toBe('INVALID_UPLOAD_PARTS');
    await expectStillUploading();
  });

  // 2. Listagem de Partes

  it('reports-open-upload-as-not-assembled', async () => {
    const empty = await listParts().expect(200);
    expect(bodyOf(empty)).toMatchObject({ parts: [], file_assembled: false });

    await sendPart();

    const sent = await listParts().expect(200);
    expect(bodyOf(sent)).toMatchObject({
      parts: [{ part_number: 1 }],
      file_assembled: false,
    });
  });

  it('resumes-completion-when-file-is-already-assembled', async () => {
    const etag = await sendPart();
    const { storage_key, upload_id } = await findUpload();
    await storage.completeMultipartUpload(storage_key, upload_id!, [
      { partNumber: 1, etag },
    ]);

    const listed = await listParts().expect(200);
    expect(bodyOf(listed)).toMatchObject({
      parts: [],
      file_assembled: true,
      part_size_bytes: 67108864,
      part_count: 1,
    });
    expect(
      new Date(bodyOf(listed).upload_expires_at).getTime(),
    ).toBeGreaterThan(Date.now());
    await expectStillUploading();

    const res = await complete([{ part_number: 1, etag }]).expect(202);

    expect(bodyOf(res)).toEqual({
      public_id: publicId,
      processing_status: 'processing',
    });
    // The video worker may already have taken the job
    const video = await findUpload();
    expect(video.processing_status).not.toBe(VideoProcessingStatus.UPLOADING);
    expect(video.upload_id).toBeNull();
  });

  it('reports-missing-upload-as-not-in-progress', async () => {
    const { storage_key, upload_id } = await findUpload();
    await storage.abortMultipartUpload(storage_key, upload_id!);

    const res = await listParts().expect(409);

    expect(bodyOf(res).error).toBe('UPLOAD_NOT_IN_PROGRESS');
    await expectStillUploading();
  });
});
