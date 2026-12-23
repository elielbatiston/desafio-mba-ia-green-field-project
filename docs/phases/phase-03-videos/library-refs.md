---
libs:
  "@aws-sdk/client-s3":
    version: "^3.1196.0"
    context7_id: "/aws/aws-sdk-js-v3"
    fetched_at: "2026-12-23T08:52:11-03:00"
  "@aws-sdk/s3-request-presigner":
    version: "^3.1196.0"
    context7_id: "/aws/aws-sdk-js-v3"
    fetched_at: "2026-12-23T08:52:11-03:00"
  pg-boss:
    version: "^12.43.0"
    context7_id: "/timgit/pg-boss"
    fetched_at: "2026-12-23T08:52:11-03:00"
sources_mtime:
  docs/decisions/technical-decisions-phase-03-videos.md: "2026-12-23T09:01:14-03:00"
---

# phase-03-videos — Library References

Distilled docs for libraries decided in this slice, pulled via Context7. None is installed yet; versions are the latest on npm on 2026-12-23. Items marked **Unverified** are not covered by the fetched docs.

### @aws-sdk/client-s3

Used by TD-01, TD-02 and TD-06. Node >= 20.

**Client for an S3-compatible server.** A custom `endpoint` with `forcePathStyle: true` puts the bucket name in the URL path. `region` and `credentials` are passed explicitly.

```ts
const client = new S3Client({
  endpoint,               // internal endpoint (Compose service name) or public endpoint (signing only)
  forcePathStyle: true,
  region,
  credentials: { accessKeyId, secretAccessKey },
  requestChecksumCalculation: 'WHEN_REQUIRED',
});
```

TD-01 calls for two endpoints, so two client instances: one for API and worker traffic, one used only to sign URLs for the browser.

**Checksums.** `requestChecksumCalculation` and `responseChecksumValidation` default to `WHEN_SUPPORTED`. With `WHEN_REQUIRED`, an operation that does not require a checksum, such as `UploadPart`, gets none added automatically. This matters for presigned part URLs, because the signer does not have the part's bytes.

**Multipart commands.**

| Command | Key input | Returns |
|---------|-----------|---------|
| `CreateMultipartUploadCommand` | `Bucket`, `Key`, `ContentType` | `UploadId` |
| `UploadPartCommand` | `Bucket`, `Key`, `UploadId`, `PartNumber` | `ETag` |
| `ListPartsCommand` | `Bucket`, `Key`, `UploadId`, `MaxParts`, `PartNumberMarker` | uploaded parts, paginated |
| `CompleteMultipartUploadCommand` | `Bucket`, `Key`, `UploadId`, `MultipartUpload: { Parts: [{ PartNumber, ETag }] }` | final `ETag` |
| `AbortMultipartUploadCommand` | `Bucket`, `Key`, `UploadId` | — |

**Response header overrides.** `GetObjectCommand` accepts overrides such as `Content-Disposition` and `Content-Type`. They only work on signed requests, which includes presigned URLs.

### @aws-sdk/s3-request-presigner

Used by TD-02 (part URLs) and TD-06 (playback and download URLs). Node >= 20.

```ts
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

// upload part
await getSignedUrl(client, new UploadPartCommand({ Bucket, Key, UploadId, PartNumber }), { expiresIn });

// playback
await getSignedUrl(client, new GetObjectCommand({ Bucket, Key }), { expiresIn });

// download
await getSignedUrl(
  client,
  new GetObjectCommand({ Bucket, Key, ResponseContentDisposition: 'attachment; filename="video.mp4"' }),
  { expiresIn },
);
```

- `expiresIn` is in seconds and defaults to 900 (15 minutes). TD-06 needs a lifetime that covers a viewing session, so always pass it.
- The host is part of the signature: sign with the client that uses the public endpoint.

### pg-boss

Used by TD-03 and TD-04. Node >= 22.12, ESM-only (`"type": "module"`).

**Constructor and lifecycle.**

- `new PgBoss({ connectionString, schema: 'jobs' })`, then `start()`.
- `migrate` defaults to installing or migrating the pg-boss schema on `start()`. With `migrate: false`, `start()` throws when the schema is missing or older than the installed version.
- `stop()` waits for active jobs, up to `timeout` (default 30000 ms), and closes the pool.

**Queue options for long jobs.**

```ts
await boss.createQueue('video-processing-dlq');   // the dead letter queue must exist first
await boss.createQueue('video-processing', {
  retryLimit, retryDelay, retryBackoff: true,
  expireInSeconds,      // longest an attempt may take; default 15 minutes
  heartbeatSeconds,     // worker liveness check; disabled by default, minimum 10
  deadLetter: 'video-processing-dlq',
});
```

- The default 15-minute expiration is likely too short for large files. Set it above the slowest expected job.
- With `heartbeatSeconds: 60`, a dead worker is detected within about two minutes, however long the expiration is. `work()` sends heartbeats on its own.
- A job can run twice after a false "dead worker" detection, so the handler must be idempotent.

**Enqueue inside an existing transaction (the reason TD-03 chose it).** `send(name, data, { db })` accepts any object with this interface:

```ts
interface Db {
  executeSql(text: string, values: any[]): Promise<{ rows: any[] }>;
}
```

- Built-in adapters: Knex, Kysely, Drizzle, Prisma, PGlite and Bun SQL. There is none for TypeORM, so the project writes a small wrapper.
- Some pg-boss statements hold several SQL statements in one text. For those, `executeSql` must return an array with every statement's result, as `pg` does.
- **Unverified:** delegating to the raw `pg` client of the TypeORM `QueryRunner` should satisfy this, while `manager.query()` returns rows in a different shape. Cover the wrapper with an integration test that also checks rollback.

**Worker.**

```ts
await boss.work('video-processing', { batchSize: 1, localConcurrency: 1 }, async ([job]) => {
  // job.id, job.data, job.retryCount, job.signal
});
```

- The handler receives an array of jobs. Throwing fails the job and makes it available for retry.
- `job.signal` aborts when the attempt expires, on shutdown, or when a heartbeat finds that the worker lost the job. Pass it to the FFmpeg child process so that it stops.

**Unverified:** loading this ESM-only package from the CommonJS project under Jest. TD-03 asks to validate this in the container before building on it.
