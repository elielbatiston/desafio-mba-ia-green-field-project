import { ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3';
import { ConfigModule } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import storageConfig from '../config/storage.config';
import { createS3Client } from './create-s3-client';
import { setupStorage } from './setup-storage';
import { UploadNotFoundError } from './storage.errors';
import { StorageModule } from './storage.module';
import { StorageService } from './storage.service';

// S3 rejects a multipart upload whose non-final parts are smaller than 5 MiB.
const FIRST_PART_BYTES = 5 * 1024 * 1024;
const BROWSER_ORIGIN = 'http://localhost:3001';

describe('StorageService (integration)', () => {
  // The public host is unreachable from inside the container.
  const config = {
    ...storageConfig(),
    publicEndpoint: storageConfig().endpoint,
    bucket: 'streamtube-test-storage',
  };
  const createdKeys: string[] = [];
  let module: TestingModule;
  let client: S3Client;
  let service: StorageService;

  const newKey = () => {
    const key = `videos/${randomUUID()}/original`;
    createdKeys.push(key);
    return key;
  };

  const storeObject = async (body: Buffer) => {
    const key = newKey();
    await service.putObject(key, body, 'video/mp4');
    return key;
  };

  const compileStorage = (publicEndpoint = config.publicEndpoint) =>
    Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, load: [storageConfig] }),
        StorageModule,
      ],
    })
      .overrideProvider(storageConfig.KEY)
      .useValue({ ...config, publicEndpoint })
      .compile();

  const internalUrl = async (
    key: string,
    options: { downloadFilename?: string; contentType?: string } = {},
  ) => {
    const { url } = await service.signGetUrl(key, {
      audience: 'internal',
      expiresInSeconds: 60,
      ...options,
    });
    return url;
  };

  const signPart = async (
    key: string,
    uploadId: string,
    partNumber: number,
  ) => {
    const { parts } = await service.signUploadParts(key, uploadId, [
      partNumber,
    ]);
    return parts[0].url;
  };

  const download = async (url: string) =>
    Buffer.from(await (await fetch(url)).arrayBuffer());

  const uploadPart = async (url: string, body: Buffer) => {
    const response = await fetch(url, {
      method: 'PUT',
      body: new Uint8Array(body),
      headers: { Origin: BROWSER_ORIGIN },
    });
    expect(response.status).toBe(200);
    return response;
  };

  beforeAll(async () => {
    client = createS3Client(config, config.endpoint);
    await setupStorage(client, config);

    module = await compileStorage();
    service = module.get(StorageService);
  });

  afterAll(async () => {
    await Promise.all(createdKeys.map((key) => service.deleteObject(key)));
    client.destroy();
    await module.close();
  });

  describe('multipart upload', () => {
    it('should resume and complete a two-part upload sent through signed URLs', async () => {
      const key = newKey();
      const first = randomBytes(FIRST_PART_BYTES);
      const second = randomBytes(1024);
      const uploadId = await service.createMultipartUpload(key, 'video/mp4');

      const response = await uploadPart(
        await signPart(key, uploadId, 1),
        first,
      );
      expect(response.headers.get('access-control-expose-headers')).toMatch(
        /etag/i,
      );

      // Resume: the storage is the source of truth for what was already sent.
      const sent = await service.listParts(key, uploadId);
      expect(sent).toEqual([
        {
          partNumber: 1,
          etag: response.headers.get('etag'),
          size: first.length,
        },
      ]);

      await uploadPart(await signPart(key, uploadId, 2), second);
      await service.completeMultipartUpload(
        key,
        uploadId,
        await service.listParts(key, uploadId),
      );

      const stored = await download(await internalUrl(key));
      expect(stored.equals(Buffer.concat([first, second]))).toBe(true);
      expect(await service.getObjectSize(key)).toBe(
        first.length + second.length,
      );
    }, 30000);

    it('should list the parts of every page', async () => {
      const key = newKey();
      const uploadId = await service.createMultipartUpload(key, 'video/mp4');
      const partNumbers = Array.from({ length: 1005 }, (_, i) => i + 1);
      const { parts: urls } = await service.signUploadParts(
        key,
        uploadId,
        partNumbers,
      );

      for (let i = 0; i < urls.length; i += 50) {
        await Promise.all(
          urls
            .slice(i, i + 50)
            .map(({ url }) => uploadPart(url, Buffer.from('a'))),
        );
      }

      const parts = await service.listParts(key, uploadId);
      expect(parts.map((part) => part.partNumber)).toEqual(partNumbers);
      await service.abortMultipartUpload(key, uploadId);
    }, 60000);

    it('should discard the upload on abort', async () => {
      const key = newKey();
      const uploadId = await service.createMultipartUpload(key, 'video/mp4');
      await uploadPart(
        await signPart(key, uploadId, 1),
        Buffer.from('partial'),
      );

      await service.abortMultipartUpload(key, uploadId);

      await expect(service.listParts(key, uploadId)).rejects.toThrow(
        UploadNotFoundError,
      );
      await expect(
        service.completeMultipartUpload(key, uploadId, [
          { partNumber: 1, etag: '"missing"' },
        ]),
      ).rejects.toThrow(UploadNotFoundError);
    });

    it('should discard the parts of an open upload', async () => {
      const key = newKey();
      const uploadId = await service.createMultipartUpload(key, 'video/mp4');

      await service.discardUpload(key, uploadId);

      await expect(service.listParts(key, uploadId)).rejects.toThrow(
        UploadNotFoundError,
      );
    });

    it('should delete the object of an upload already completed', async () => {
      const key = newKey();
      const uploadId = await service.createMultipartUpload(key, 'video/mp4');
      const response = await uploadPart(
        await signPart(key, uploadId, 1),
        Buffer.from('whole'),
      );
      await service.completeMultipartUpload(key, uploadId, [
        { partNumber: 1, etag: response.headers.get('etag')! },
      ]);

      await service.discardUpload(key, uploadId);

      expect(await service.getObjectSize(key)).toBeNull();
    });
  });

  describe('objects', () => {
    it('should report the size, then null once deleted', async () => {
      const key = await storeObject(Buffer.from('12345'));
      expect(await service.getObjectSize(key)).toBe(5);

      await service.deleteObject(key);

      expect(await service.getObjectSize(key)).toBeNull();
      const listing = await client.send(
        new ListObjectsV2Command({ Bucket: config.bucket, Prefix: key }),
      );
      expect(listing.KeyCount).toBe(0);
    });

    it('should answer a Range request with 206 and only that slice', async () => {
      const body = randomBytes(1000);
      const key = await storeObject(body);

      const response = await fetch(await internalUrl(key), {
        headers: { Range: 'bytes=0-99' },
      });

      expect(response.status).toBe(206);
      const slice = Buffer.from(await response.arrayBuffer());
      expect(slice.equals(body.subarray(0, 100))).toBe(true);
    });

    it('should serve a download as an attachment with the original name', async () => {
      const filename = `Férias "em família" (parte 1) d'água.mp4`;
      const key = await storeObject(Buffer.from('video'));

      const response = await fetch(
        await internalUrl(key, { downloadFilename: filename }),
      );

      const disposition = response.headers.get('content-disposition')!;
      expect(disposition).toMatch(/^attachment; filename="[^"]*";/);
      const encoded = disposition.split("filename*=UTF-8''")[1];
      expect(decodeURIComponent(encoded)).toBe(filename);
    });

    it('should serve the content type asked for in the signature', async () => {
      const key = await storeObject(Buffer.from('video'));

      const response = await fetch(
        await internalUrl(key, { contentType: 'video/webm' }),
      );

      expect(response.headers.get('content-type')).toBe('video/webm');
    });

    it('should report when the signed URL expires', async () => {
      const before = Math.floor(Date.now() / 1000) * 1000;

      const { url, expiresAt } = await service.signGetUrl('key', {
        audience: 'internal',
        expiresInSeconds: 60,
      });

      const query = new URL(url).searchParams;
      expect(query.get('X-Amz-Expires')).toBe('60');
      expect(expiresAt.getTime()).toBeGreaterThanOrEqual(before + 60_000);
      expect(expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 60_000);
      expect(query.get('X-Amz-Date')).toBe(
        new Date(expiresAt.getTime() - 60_000)
          .toISOString()
          .replace(/[-:]|\.\d{3}/g, ''),
      );
    });

    it('should refuse an unsigned request with 403', async () => {
      const key = await storeObject(Buffer.from('video'));

      const response = await fetch(
        `${config.endpoint}/${config.bucket}/${key}`,
      );

      expect(response.status).toBe(403);
    });

    it('should refuse an expired signature with 403', async () => {
      const key = await storeObject(Buffer.from('video'));
      const { url } = await service.signGetUrl(key, {
        audience: 'internal',
        expiresInSeconds: 1,
      });

      await sleep(2100);

      expect((await fetch(url)).status).toBe(403);
    });
  });

  describe('public URLs', () => {
    it('should sign browser-facing URLs with the public host', async () => {
      const publicModule = await compileStorage('http://public.example:8333');
      const publicService = publicModule.get(StorageService);

      const {
        parts: [part],
      } = await publicService.signUploadParts('key', 'upload', [1]);
      const playback = await publicService.signGetUrl('key', {
        audience: 'public',
        expiresInSeconds: 60,
      });
      const internal = await publicService.signGetUrl('key', {
        audience: 'internal',
        expiresInSeconds: 60,
      });

      expect(new URL(part.url).host).toBe('public.example:8333');
      expect(new URL(playback.url).host).toBe('public.example:8333');
      expect(new URL(internal.url).host).toBe(new URL(config.endpoint).host);
      await publicModule.close();
    });
  });
});
