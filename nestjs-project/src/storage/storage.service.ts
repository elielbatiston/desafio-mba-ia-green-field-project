import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListPartsCommand,
  type ListPartsCommandOutput,
  NotFound,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Inject, Injectable } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import storageConfig from '../config/storage.config';
import { attachmentDisposition } from './content-disposition';
import {
  SIGNED_URL_TTL_SECONDS,
  STORAGE_INTERNAL_CLIENT,
  STORAGE_PUBLIC_CLIENT,
} from './storage.constants';
import { UploadNotFoundError } from './storage.errors';

export interface UploadedPart {
  partNumber: number;
  etag: string;
  size: number;
}

export type CompletedPart = Pick<UploadedPart, 'partNumber' | 'etag'>;

export interface SignedUrl {
  url: string;
  expiresAt: Date;
}

export interface SignedPartUrls {
  parts: { partNumber: number; url: string }[];
  expiresAt: Date;
}

export interface SignGetUrlOptions {
  expiresInSeconds: number;
  /** `public` URLs go to the browser; `internal` ones stay in the Compose network. */
  audience: 'public' | 'internal';
  /** When set, the response is served as an attachment with this name. */
  downloadFilename?: string;
  /** Overrides the `Content-Type` the object was stored with. */
  contentType?: string;
}

/** The signature carries whole seconds, so the expiry is derived from them. */
function signingWindow(expiresIn: number) {
  const signingDate = new Date(Math.floor(Date.now() / 1000) * 1000);
  const expiresAt = new Date(signingDate.getTime() + expiresIn * 1000);
  return { signingDate, expiresIn, expiresAt };
}

function toUploadError(key: string, error: unknown): unknown {
  return error instanceof Error && error.name === 'NoSuchUpload'
    ? new UploadNotFoundError(key, { cause: error })
    : error;
}

@Injectable()
export class StorageService {
  private readonly bucket: string;

  constructor(
    @Inject(STORAGE_INTERNAL_CLIENT) private readonly internalClient: S3Client,
    @Inject(STORAGE_PUBLIC_CLIENT) private readonly publicClient: S3Client,
    @Inject(storageConfig.KEY) config: ConfigType<typeof storageConfig>,
  ) {
    this.bucket = config.bucket;
  }

  async createMultipartUpload(
    key: string,
    contentType: string,
  ): Promise<string> {
    const { UploadId } = await this.internalClient.send(
      new CreateMultipartUploadCommand({
        Bucket: this.bucket,
        Key: key,
        ContentType: contentType,
      }),
    );
    return UploadId!;
  }

  async signUploadParts(
    key: string,
    uploadId: string,
    partNumbers: number[],
  ): Promise<SignedPartUrls> {
    const { signingDate, expiresIn, expiresAt } = signingWindow(
      SIGNED_URL_TTL_SECONDS.UPLOAD_PART,
    );
    const parts = await Promise.all(
      partNumbers.map(async (partNumber) => ({
        partNumber,
        url: await getSignedUrl(
          this.publicClient,
          new UploadPartCommand({
            Bucket: this.bucket,
            Key: key,
            UploadId: uploadId,
            PartNumber: partNumber,
          }),
          { signingDate, expiresIn },
        ),
      })),
    );
    return { parts, expiresAt };
  }

  async listParts(key: string, uploadId: string): Promise<UploadedPart[]> {
    const parts: UploadedPart[] = [];
    let marker: string | undefined;

    do {
      const page: ListPartsCommandOutput = await this.internalClient
        .send(
          new ListPartsCommand({
            Bucket: this.bucket,
            Key: key,
            UploadId: uploadId,
            PartNumberMarker: marker,
          }),
        )
        .catch((error: unknown) => {
          throw toUploadError(key, error);
        });
      for (const part of page.Parts ?? []) {
        parts.push({
          partNumber: part.PartNumber!,
          etag: part.ETag!,
          size: part.Size!,
        });
      }
      marker = page.IsTruncated ? page.NextPartNumberMarker : undefined;
    } while (marker);

    return parts;
  }

  async completeMultipartUpload(
    key: string,
    uploadId: string,
    parts: CompletedPart[],
  ): Promise<void> {
    await this.internalClient
      .send(
        new CompleteMultipartUploadCommand({
          Bucket: this.bucket,
          Key: key,
          UploadId: uploadId,
          MultipartUpload: {
            Parts: [...parts]
              .sort((a, b) => a.partNumber - b.partNumber)
              .map(({ partNumber, etag }) => ({
                PartNumber: partNumber,
                ETag: etag,
              })),
          },
        }),
      )
      .catch((error: unknown) => {
        throw toUploadError(key, error);
      });
  }

  async abortMultipartUpload(key: string, uploadId: string): Promise<void> {
    await this.internalClient
      .send(
        new AbortMultipartUploadCommand({
          Bucket: this.bucket,
          Key: key,
          UploadId: uploadId,
        }),
      )
      .catch((error: unknown) => {
        throw toUploadError(key, error);
      });
  }

  /**
   * Removes whatever an upload has stored: the parts while it is open, or the
   * assembled object when it has already been closed.
   */
  async discardUpload(key: string, uploadId: string): Promise<void> {
    try {
      await this.abortMultipartUpload(key, uploadId);
    } catch (error) {
      if (!(error instanceof UploadNotFoundError)) throw error;
      await this.deleteObject(key);
    }
  }

  async putObject(
    key: string,
    body: Buffer,
    contentType: string,
  ): Promise<void> {
    await this.internalClient.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    );
  }

  /** Returns `null` when the object does not exist. */
  async getObjectSize(key: string): Promise<number | null> {
    try {
      const { ContentLength } = await this.internalClient.send(
        new HeadObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      return ContentLength!;
    } catch (error) {
      if (error instanceof NotFound) return null;
      throw error;
    }
  }

  async deleteObject(key: string): Promise<void> {
    await this.internalClient.send(
      new DeleteObjectCommand({ Bucket: this.bucket, Key: key }),
    );
  }

  async signGetUrl(
    key: string,
    {
      expiresInSeconds,
      audience,
      downloadFilename,
      contentType,
    }: SignGetUrlOptions,
  ): Promise<SignedUrl> {
    const { signingDate, expiresIn, expiresAt } =
      signingWindow(expiresInSeconds);
    const url = await getSignedUrl(
      audience === 'public' ? this.publicClient : this.internalClient,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ResponseContentType: contentType,
        ResponseContentDisposition:
          downloadFilename === undefined
            ? undefined
            : attachmentDisposition(downloadFilename),
      }),
      { signingDate, expiresIn },
    );
    return { url, expiresAt };
  }
}
