import {
  DeleteBucketCommand,
  GetBucketCorsCommand,
  GetBucketLifecycleConfigurationCommand,
  HeadBucketCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import storageConfig from '../config/storage.config';
import { createS3Client } from './create-s3-client';
import { setupStorage } from './setup-storage';

describe('setupStorage (integration)', () => {
  const options = {
    bucket: `streamtube-test-setup-${Date.now()}`,
    corsAllowedOrigins: ['http://localhost:3001'],
  };
  let client: S3Client;

  const readConfiguration = async () => {
    const [cors, lifecycle] = await Promise.all([
      client.send(new GetBucketCorsCommand({ Bucket: options.bucket })),
      client.send(
        new GetBucketLifecycleConfigurationCommand({ Bucket: options.bucket }),
      ),
    ]);
    return { cors: cors.CORSRules, lifecycle: lifecycle.Rules };
  };

  beforeAll(async () => {
    const config = storageConfig();
    client = createS3Client(config, config.endpoint);
    await setupStorage(client, options);
  });

  afterAll(async () => {
    await client.send(new DeleteBucketCommand({ Bucket: options.bucket }));
    client.destroy();
  });

  it('should create the bucket', async () => {
    await expect(
      client.send(new HeadBucketCommand({ Bucket: options.bucket })),
    ).resolves.toBeDefined();
  });

  it('should allow the configured origins and expose ETag', async () => {
    const { cors } = await readConfiguration();

    expect(cors).toEqual([
      expect.objectContaining({
        AllowedOrigins: ['http://localhost:3001'],
        AllowedMethods: ['PUT', 'GET', 'HEAD'],
        ExposeHeaders: ['ETag'],
      }),
    ]);
  });

  it('should abort incomplete multipart uploads after 2 days', async () => {
    const { lifecycle } = await readConfiguration();

    expect(lifecycle).toEqual([
      expect.objectContaining({
        Status: 'Enabled',
        AbortIncompleteMultipartUpload: { DaysAfterInitiation: 2 },
      }),
    ]);
  });

  it('should succeed again and keep the same configuration', async () => {
    const before = await readConfiguration();

    await setupStorage(client, options);

    expect(await readConfiguration()).toEqual(before);
  });
});
