---
scope_type: phase
related_phases: [3]
status: decided
date: 2026-12-23
scope_description: "Backend foundation for video upload and processing: object storage server, 10GB upload protocol, background job queue, video worker topology, video state model, playback/download delivery, and the public video identifier."
---

# Technical Decisions — Phase 03: Upload e Processamento de Vídeos

_Subprojects in scope:_

- `nestjs-project/` — primary subproject. Receives the storage and queue integrations, the `videos` domain (draft creation, upload handshake, playback and download endpoints), the video worker, and the new Compose services.
- `next-frontend/` — Frontend deferred: this research was requested for the backend only, and no phase 03 capability names a screen. No open frontend decision in this document. The `Cross-layer` TDs (TD-02, TD-05, TD-06, TD-07) fix the contract the frontend will consume later; only their backend side is implemented in this phase.

> Cross-doc anchors (already decided — do NOT reopen):
> - **Strict BFF:** `next-frontend-config-base/TD-03`. The browser never calls NestJS directly. That TD already anticipates presigned object-storage URLs for large video payloads.
> - **Config:** `phase-01-configuracao-base/TD-01..TD-04`. New storage and queue settings follow `@nestjs/config`, Joi, and one `registerAs` file per domain.
> - **HTTP contract:** `phase-02-auth/TD-06` (class-validator), `phase-02-auth/TD-07` (`{ statusCode, error, message }` envelope), `openapi-docs-nestjs/TD-01..TD-02` (`@nestjs/swagger` plus the exported `openapi.json`).
> - **Rate limiting:** `phase-02-auth/TD-08`. `ThrottlerGuard` is registered as a global guard with 10 requests per minute, so it applies to video endpoints too.

> Runtime facts that constrain the options: NestJS 11.1, TypeORM 0.3.28, `pg` 8.20, PostgreSQL 17, Node 25.6 in the container, Jest 30.3.0, and a CommonJS project (no `"type": "module"`).

> TD dependencies: TD-02 and TD-06 depend on TD-01. TD-04 depends on TD-03. TD-05 depends on TD-02.

---

## TD-01: Object Storage Server for the Docker Environment

**Scope:** Backend

**Capability:** Serviço de armazenamento de arquivos (vídeos e thumbnails)

**Context:** The architecture diagram names "S3 or MinIO". The MinIO repository was archived in April 2026 and its README states it is no longer maintained, so the local server has to be chosen again. All options below speak the S3 API, so application code uses `@aws-sdk/client-s3` in every case and production can point to AWS S3 or another compatible provider through configuration.

**Options:**

### Option A: SeaweedFS
- Apache-2.0 object store with an S3 gateway. A single container starts with S3 enabled, taking credentials and an initial bucket from environment variables.
- **Pros:** Actively released (4.59 on 2026-12-21). Its docs list presigned URLs, multipart upload, CORS, range requests and lifecycle abort of incomplete multipart uploads. No bootstrap steps.
- **Cons:** The all-in-one container also runs services this project does not need (WebDAV, admin UI). `response-content-disposition` override, needed for downloads, was found in the source code but not in the docs.

### Option B: Garage
- AGPL-3.0 object store aimed at small and medium self-hosted installs.
- **Pros:** Light. Its S3 compatibility page lists presigned URLs, multipart, CORS and lifecycle abort of incomplete multipart uploads.
- **Cons:** Needs a `garage.toml` file as well as environment variables. No bucket policies, ACLs or versioning. Range support is not detailed on the compatibility page.

### Option C: RustFS
- Apache-2.0 object store written in Rust, aiming for MinIO-compatible behaviour.
- **Pros:** Closest in spirit to MinIO. Active development (1.1.0 on 2026-12-18).
- **Cons:** The youngest option; 2026 comparisons advise against trusting it with data that cannot be lost. Feature support was not verified against its own docs in this research.

### Option D: MinIO, frozen at the last community release
- Keep MinIO through an old mirror image or a third-party rebuild.
- **Pros:** Matches the current diagram. Large body of existing tutorials.
- **Cons:** Archived upstream with no further fixes from the project. Official community images are no longer published, so the project would depend on a mirror or a third-party rebuild.

**Recommendation:** **Option A (SeaweedFS)** — it is maintained, covers the S3 operations that TD-02 and TD-06 need, and starts from one Compose service with environment variables only. The cost is a container that carries unused services. Because the code depends only on the S3 API, the choice is reversible.

**Contract consequence:** two endpoint settings are needed. The internal one uses the Compose service name and serves the API and the worker. The public one is reachable from the browser and is used only to sign URLs, because the host is part of the signature. This does not conflict with the project's "never `localhost`" rule, which covers container-to-container traffic.

**Sources:** [MinIO repository](https://github.com/minio/minio) · [SeaweedFS S3 API](https://github.com/seaweedfs/seaweedfs/wiki/Amazon-S3-API) · [SeaweedFS lifecycle](https://github.com/seaweedfs/seaweedfs/wiki/S3-Lifecycle) · [Garage S3 compatibility](https://garagehq.deuxfleurs.fr/documentation/reference-manual/s3-compatibility/) · [RustFS repository](https://github.com/rustfs/rustfs) · [RustFS, SeaweedFS and Garage compared](https://blog.elest.io/rustfs-vs-seaweedfs-vs-garage-which-minio-alternative-should-you-pick/)

**Decision:** A (SeaweedFS)
**Libraries:** @aws-sdk/client-s3

---

## TD-02: Upload Protocol for Files up to 10GB

**Scope:** Cross-layer

**Capability:** Transversal — covers: "Upload de vídeos com suporte a arquivos de até 10GB sem impacto na performance", "Pré-cadastro automático do vídeo como rascunho ao iniciar o upload"

**Context:** The project plan requires uploads that do not block the system and that can resume after a connection failure. The handshake lives on both sides: the backend creates the draft and authorizes the transfer, and the browser sends the bytes. Under the strict BFF rule, any protocol that ends at NestJS would push 10GB through Next.js as well. Depends on TD-01.

**Options:**

### Option A: S3 multipart upload with presigned URLs
- The API creates the draft video and the multipart upload, then returns presigned URLs for the parts. The browser sends each part straight to storage and asks the API to complete the upload. To resume, the client asks which parts already exist and sends the rest.
- **Backend impact:** endpoints to start, sign parts, list parts, complete and abort. **Frontend impact:** slices the file, uploads parts in parallel, retries, and keeps each part's `ETag`.
- **Pros:** Video bytes never touch the API or the BFF. Resumable. Uses only the S3 API already required by TD-01.
- **Cons:** More steps in the client. Storage needs CORS rules that expose `ETag`. The API only sees the file after completion, so size and type must be checked then.

### Option B: tus protocol served by NestJS
- `@tus/server` with `@tus/s3-store` mounted in the API. The client uses a standard tus library.
- **Backend impact:** receives every byte and forwards it to storage. **Frontend impact:** simple client code through an existing library.
- **Pros:** Resume is defined by the protocol. Mature clients. Hooks for draft creation and completion.
- **Cons:** 10GB flows through the API, and also through the BFF unless the strict BFF rule is broken. Multiple API instances need a shared locker. Both packages are ESM-only, which is friction in this CommonJS project.

### Option C: Streaming `multipart/form-data` through the API
- A single request streamed by the API to storage without buffering the whole file.
- **Backend impact:** one endpoint holding a very long request. **Frontend impact:** a plain form upload.
- **Pros:** The simplest contract. The API controls the full stream.
- **Cons:** No resume: a dropped connection restarts from zero, which misses a stated requirement. Same traffic problem as Option B, plus proxy timeouts on long requests.

**Recommendation:** **Option A (S3 multipart with presigned URLs)** — it is the only option that meets the 10GB and resume requirements while keeping the strict BFF rule and keeping video traffic out of both Node processes. The cost is a longer handshake and more client logic.

**Contract consequences:**
- S3 allows parts from 5 MiB to 5 GiB and up to 10,000 parts. With 64 MiB parts, a 10GB file needs about 160.
- Part URLs should be signed in batches. Signing one per request would exceed the global limit of 10 requests per minute.
- Abandoned uploads need an expiry policy covering both the stored parts (lifecycle rule) and the draft row. That window also defines how long a user can resume.

**Sources:** [S3 multipart limits](https://docs.aws.amazon.com/AmazonS3/latest/userguide/qfacts.html) · [Aborting incomplete uploads](https://docs.aws.amazon.com/AmazonS3/latest/userguide/mpu-abort-incomplete-mpu-lifecycle-config.html) · [`@tus/server`](https://github.com/tus/tus-node-server/blob/main/packages/server/README.md) · [`@tus/s3-store`](https://github.com/tus/tus-node-server/blob/main/packages/s3-store/README.md)

**Decision:** A (S3 multipart with presigned URLs)
**Libraries:** @aws-sdk/client-s3, @aws-sdk/s3-request-presigner

**Revisions:**

- 2026-12-23 — Video endpoints (upload handshake, status, playback, download) get their own rate limits instead of the global 10 requests per minute; the global guard stays. Rationale: `ThrottlerGuard` registered through `APP_GUARD` applies to the whole application (see the revision of `phase-02-auth/TD-08`).
- 2026-12-23 — An interrupted upload can be resumed for 24 hours; after that, the stored parts and the draft are removed. Rationale: sets the expiry window this TD left open and leaves no empty drafts behind.

---

## TD-03: Background Job Queue

**Scope:** Backend

**Capability:** Serviço de processamento em segundo plano (filas)

**Context:** The architecture diagram leaves the message queue as "TBD". Jobs here are few but long, since a single video can take minutes. What matters is not losing a job between the database and the queue, detecting a dead worker, and retrying. Raw throughput matters little.

**Options:**

### Option A: pg-boss (queue on PostgreSQL)
- Node.js job queue that stores jobs in PostgreSQL 13+. `send()` accepts a custom `db` object, so a job can be created inside an existing transaction.
- **Pros:** The video update and the job commit or roll back together. No new infrastructure. Heartbeat detects a dead worker long before the job's time limit. Retries included.
- **Cons:** No official NestJS module. No built-in TypeORM adapter, so a small `executeSql` wrapper is needed. Version 12 is ESM-only: the installed Jest 30.3.0 refuses to `require` ESM packages, so a Jest upgrade within v30 is likely needed. Queue load shares the main database.

### Option B: BullMQ + Redis
- The common Node.js queue, integrated through `@nestjs/bullmq`. Adds a Redis service.
- **Pros:** Official NestJS integration with decorators; `@nestjs/bullmq` 11.x is CommonJS and supports Nest 11. Most widely used and documented. Automatic lock renewal and stalled-job recovery. Matches the diagram's separate queue container.
- **Cons:** Adds Redis to run and back up. The database and the queue cannot share a transaction, so a crash between the two writes can leave a video without a job. That needs a reconciliation routine.

### Option C: BullMQ with its PostgreSQL backend
- The same BullMQ API running on PostgreSQL, introduced in version 6.
- **Pros:** No Redis. Same API as Option B, so moving to Redis later is mostly configuration.
- **Cons:** Recent; BullMQ's docs call Redis "the default and the most battle-tested option". No documented way to enqueue inside an application transaction was found, so it keeps Option B's main weakness. Use through `@nestjs/bullmq` was not verified.

**Recommendation:** **Option A (pg-boss)** — enqueueing in the same transaction removes a whole class of stuck videos, and it follows phase 02, which used PostgreSQL instead of adding Redis. The cost is a thin hand-written NestJS integration and the ESM adjustment in Jest. Option B is a strong alternative if official NestJS support weighs more than running one less service.

**To validate first:** Jest's changelog lists `require()` of ESM on Node 24.9+ from 30.4 onward, with fixes in 30.5. Confirm this with pg-boss in the container before building on it.

**Sources:** [pg-boss requirements](https://github.com/timgit/pg-boss/blob/master/README.md) · [pg-boss transaction adapters](https://github.com/timgit/pg-boss/blob/master/docs/api/adapters.md) · [pg-boss heartbeat](https://github.com/timgit/pg-boss/blob/master/docs/api/queues.md) · [BullMQ PostgreSQL backend](https://docs.bullmq.io/guide/postgresql) · [Jest changelog](https://github.com/jestjs/jest/blob/main/CHANGELOG.md)

**Decision:** A (pg-boss)
**Libraries:** pg-boss

---

## TD-04: Video Worker Topology

**Scope:** Backend

**Capability:** Transversal — covers: "Processamento automático do vídeo após upload (extração de duração e metadados)", "Geração automática de thumbnail a partir de um frame do vídeo"

**Context:** The diagram shows a "Video Worker" container that runs FFmpeg, reads and writes storage, and updates the database. What is open is where its code lives and how it runs. The choice affects the Compose file, the Docker images, and how entities are shared. Depends on TD-03.

**Options:**

### Option A: Second entrypoint in `nestjs-project`, in its own container
- The worker is a NestJS application without HTTP, started from a separate entry file in the same codebase. Its container image includes FFmpeg.
- **Pros:** Reuses entities, configuration and storage code. FFmpeg load stays out of the API process, and each side scales and restarts alone. Matches the diagram.
- **Cons:** Two processes to run in development. API and worker share one dependency tree. Module boundaries need care so that the worker does not load controllers or global guards.

### Option B: Separate subproject (for example `video-worker/`)
- An independent project with its own manifest, image and tests.
- **Pros:** Full isolation. Free choice of language or dependencies.
- **Cons:** Entities and configuration must be duplicated or moved to a shared package, and the monorepo has no workspace tooling. Two places to keep in step on every schema change.

### Option C: Inside the API process
- The API consumes the queue itself and starts FFmpeg as a child process.
- **Pros:** Nothing new to run. The quickest to build.
- **Cons:** FFmpeg competes with HTTP requests for the container's CPU and memory. Restarting the API interrupts jobs. Departs from the diagram.

**Recommendation:** **Option A (second entrypoint, own container)** — it gives the isolation the project plan asks for without duplicating the domain model. The cost is one more container and some discipline in module composition.

**Implementation note (not a decision):** `fluent-ffmpeg` is deprecated on npm and its repository is archived. Avoid it as a new dependency.

**Decision:** A (Second entrypoint in `nestjs-project`, own container)

**Revisions:**

- 2026-12-23 — "Metadados" means duration, width, height, video codec, audio codec, container and file size, all stored on the video. Rationale: clarifies a capability that did not list the fields; TD-06 already needs container and codec.

---

## TD-05: Video State Model

**Scope:** Cross-layer

**Capability:** Transversal — covers: "Pré-cadastro automático do vídeo como rascunho ao iniciar o upload", "Processamento automático do vídeo após upload (extração de duração e metadados)"

**Context:** A video starts as a draft when the upload begins, then is uploaded, processed, and either becomes ready or fails. Phase 04 adds draft → published and public/unlisted. The state shape is read by the API, the worker and the frontend, and changing it later means a data migration. Depends on TD-02.

**Options:**

### Option A: Two independent axes
- One field tracks processing (awaiting upload, processing, ready, failed). Another tracks publication (draft; phase 04 adds the rest).
- **Backend impact:** the worker writes only the processing field, and publishing requires it to be ready. **Frontend impact:** shows progress and publication as separate facts.
- **Pros:** Each field has one writer. A published video can be reprocessed without losing its publication state. Phase 04 extends one field and leaves the other alone.
- **Cons:** Some combinations are invalid and must be blocked by rules. Queries may filter on two fields.

### Option B: Single status enum
- One field covers everything, for example draft, uploading, processing, ready, failed, published.
- **Backend impact:** one state machine shared by the API and the worker. **Frontend impact:** a single value to render.
- **Pros:** The simplest to read and query. No invalid combinations.
- **Cons:** Mixes two concerns: a video that is a draft and still processing has two true states. Reprocessing a published video loses information. Phase 04 would rework the enum.

### Option C: Separate uploads table
- Upload sessions live in their own table (storage upload ID, expiry, state), and the video row keeps only its own status.
- **Backend impact:** one more entity and a join. **Frontend impact:** the upload has its own identifier.
- **Pros:** Keeps temporary upload data out of the video. Allows several attempts per video.
- **Cons:** More structure than one upload per video needs. Still leaves the Option A or B question open for the video itself.

**Recommendation:** **Option A (two axes)** — phase 04 already plans publication and visibility as their own flow, so separating them now avoids a migration. The cost is guarding against invalid combinations, which comes down to one rule: only a ready video can be published.

**Decision:** A (Two independent axes)

---

## TD-06: Playback and Download Delivery

**Scope:** Cross-layer

**Capability:** Transversal — covers: "Reprodução via streaming (sem necessidade de download completo)", "Download do vídeo pelo usuário"

**Context:** Playback must start without downloading the whole file, and users must be able to download the video. The choice sets how much work the worker does, how much storage is used, and what the player receives. Drafts must stay private, so a fully public bucket is not suitable. Depends on TD-01.

**Options:**

### Option A: Original file with range requests, through presigned GET URLs
- The API checks access and returns a temporary storage URL. The browser's native player fetches byte ranges. Download uses the same mechanism with a `Content-Disposition: attachment` override.
- **Backend impact:** signs URLs; the worker only extracts metadata and a thumbnail. **Frontend impact:** a plain `<video>` element.
- **Pros:** No transcoding and no extra copies. Video traffic bypasses the API and the BFF. Fits the phase's stated processing scope.
- **Cons:** Only formats that browsers can play will work, so accepted containers and codecs must be restricted. One quality for every connection. URLs expire and may need renewal.

### Option B: Transcode to a standard MP4, delivered through presigned GET URLs
- The worker converts each upload to one browser-friendly MP4. Delivery is the same as Option A.
- **Backend impact:** a long, CPU-heavy job per video. **Frontend impact:** same as Option A.
- **Pros:** Accepts almost any input format. Predictable playback.
- **Cons:** Heavy processing for files up to 10GB. Up to double the storage if the original is kept. Goes beyond the processing listed for this phase.

### Option C: HLS with several qualities
- The worker produces segments and playlists in several resolutions, and the player adapts to the connection.
- **Backend impact:** the heaviest processing, plus access control over many small files. **Frontend impact:** needs a player library in browsers without native HLS.
- **Pros:** The best viewing experience on unstable connections. The usual approach on large platforms.
- **Cons:** Multiplies CPU and storage. Presigned URLs fit poorly with playlists that reference many segments. Download still needs a single file.

### Option D: API proxy
- The API reads from storage and streams ranges to the client.
- **Backend impact:** carries all video traffic. **Frontend impact:** one stable URL, reached through the BFF.
- **Pros:** Access is checked on every request. No storage URL is exposed and nothing expires.
- **Cons:** All playback goes through the API and the BFF, against the goal of no performance impact.

**Recommendation:** **Option A (original file, presigned GET)** — it covers streaming and download with the processing this phase actually lists, and keeps video traffic out of the Node processes. The cost is a restricted set of input formats and a single quality. HLS can be added later as an extra output, since the original is kept.

**Contract consequences:**
- The worker checks container and codec with `ffprobe` and marks unsupported files as failed (TD-05).
- S3 checks expiry when each request starts, and seeking starts new requests. The URL lifetime must therefore cover a full viewing session, or the player must be able to ask for a new one.
- Thumbnails can use presigned URLs in this phase. Public, cacheable thumbnails become relevant with the listings in phases 04 and 07.

**Sources:** [Presigned URL expiry](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html) · [SeaweedFS S3 API](https://github.com/seaweedfs/seaweedfs/wiki/Amazon-S3-API)

**Decision:** A (Original file with range requests, presigned GET)
**Libraries:** @aws-sdk/client-s3, @aws-sdk/s3-request-presigner

**Revisions:**

- 2026-12-23 — In phase 03 only the authenticated owner can stream or download a video; phase 04 opens access on publication. Rationale: every video is still a draft in this phase, and drafts must stay private.
- 2026-12-23 — Accepted formats: MP4 with H.264 video and AAC audio, and WebM with VP8, VP9 or AV1 video and Opus or Vorbis audio; anything else is rejected. Rationale: the original file is delivered as is, so the list is limited to common web formats.

---

## TD-07: Public Video Identifier

**Scope:** Cross-layer

**Capability:** URL única por vídeo, sem conflito com outros vídeos

**Context:** The project plan asks for a short, unique URL that never conflicts. Phase 04 adds unlisted videos, reachable only by link, so the identifier must also be hard to guess. It becomes part of public links and cannot change afterwards.

**Options:**

### Option A: Short random ID, 11 characters
- `crypto.randomBytes(8)` encoded as base64url gives 11 URL-safe characters with 64 bits of randomness. It is stored in a unique column next to the UUID primary key.
- **Backend impact:** a unique constraint with retry on conflict. **Frontend impact:** short links such as `/watch/<id>`.
- **Pros:** Short and hard to guess. No new dependency. The project already uses the retry-on-conflict pattern in `ChannelsService`.
- **Cons:** A second identifier per video. IDs may contain `-` and `_`, which can look odd at the ends of a link.

### Option B: Expose the UUID primary key
- Use the existing `uuid` key directly in the URL.
- **Backend impact:** none. **Frontend impact:** 36-character links.
- **Pros:** Nothing to build. Collisions are not a practical concern. Hard to guess.
- **Cons:** Misses the "short URL" requirement. Ties public links to the internal key.

### Option C: Sqids
- Encodes a sequential number into a short string with a library.
- **Backend impact:** a new dependency and a numeric sequence next to the UUID key. **Frontend impact:** very short links.
- **Pros:** The shortest links. No collisions by construction.
- **Cons:** The encoding is reversible and not a security measure, so unlisted videos could be enumerated. Adds a sequence only for this purpose.

**Recommendation:** **Option A (11 random characters)** — it is the only option that is both short and hard to guess, and it needs no dependency. The cost is one extra unique column. The `nanoid` package would add little here: version 6 is ESM-only and its supported Node range excludes 25.

**Decision:** A (Short random ID, 11 characters)

---

## Decisions Summary

| ID | Scope | Decision | Recommendation | Choice |
|----|-------|----------|---------------|--------|
| TD-01 | Backend | Object Storage Server for the Docker Environment | A (SeaweedFS) | A (SeaweedFS) |
| TD-02 | Cross-layer | Upload Protocol for Files up to 10GB | A (S3 multipart with presigned URLs) | A (S3 multipart with presigned URLs) |
| TD-03 | Backend | Background Job Queue | A (pg-boss) | A (pg-boss) |
| TD-04 | Backend | Video Worker Topology | A (second entrypoint, own container) | A (Second entrypoint in `nestjs-project`, own container) |
| TD-05 | Cross-layer | Video State Model | A (two independent axes) | A (Two independent axes) |
| TD-06 | Cross-layer | Playback and Download Delivery | A (original file, presigned GET) | A (Original file with range requests, presigned GET) |
| TD-07 | Cross-layer | Public Video Identifier | A (11 random characters) | A (Short random ID, 11 characters) |

---

## Out of scope — separate task

- `docs/diagrams/software-arch.mermaid` and `README.md` still mention MinIO, and the diagram lists the queue as "TBD". Update them once TD-01 and TD-03 are decided.
