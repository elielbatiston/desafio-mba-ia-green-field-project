import 'dotenv/config';
import {
  BucketAlreadyOwnedByYou,
  CreateBucketCommand,
  HeadBucketCommand,
  NotFound,
  PutBucketCorsCommand,
  PutBucketLifecycleConfigurationCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import storageConfig from '../config/storage.config';
import { createS3Client } from './create-s3-client';

const INCOMPLETE_UPLOAD_EXPIRATION_DAYS = 2;

export interface SetupStorageOptions {
  bucket: string;
  corsAllowedOrigins: string[];
}

async function ensureBucket(client: S3Client, bucket: string): Promise<void> {
  try {
    await client.send(new HeadBucketCommand({ Bucket: bucket }));
    return;
  } catch (error) {
    if (!(error instanceof NotFound)) throw error;
  }

  try {
    // No ACL or policy: the bucket is private, access goes through signed URLs.
    await client.send(new CreateBucketCommand({ Bucket: bucket }));
  } catch (error) {
    if (!(error instanceof BucketAlreadyOwnedByYou)) throw error;
  }
}

export async function setupStorage(
  client: S3Client,
  { bucket, corsAllowedOrigins }: SetupStorageOptions,
): Promise<void> {
  await ensureBucket(client, bucket);

  await client.send(
    new PutBucketCorsCommand({
      Bucket: bucket,
      CORSConfiguration: {
        CORSRules: [
          {
            AllowedOrigins: corsAllowedOrigins,
            AllowedMethods: ['PUT', 'GET', 'HEAD'],
            AllowedHeaders: ['*'],
            // The browser needs each part's ETag to complete the upload.
            ExposeHeaders: ['ETag'],
          },
        ],
      },
    }),
  );

  await client.send(
    new PutBucketLifecycleConfigurationCommand({
      Bucket: bucket,
      LifecycleConfiguration: {
        Rules: [
          {
            ID: 'abort-incomplete-multipart-uploads',
            Status: 'Enabled',
            Filter: { Prefix: '' },
            AbortIncompleteMultipartUpload: {
              DaysAfterInitiation: INCOMPLETE_UPLOAD_EXPIRATION_DAYS,
            },
          },
        ],
      },
    }),
  );
}

async function main(): Promise<void> {
  const config = storageConfig();
  const client = createS3Client(config, config.endpoint);
  try {
    await setupStorage(client, config);
    console.log(`Storage ready: bucket "${config.bucket}"`);
  } finally {
    client.destroy();
  }
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
