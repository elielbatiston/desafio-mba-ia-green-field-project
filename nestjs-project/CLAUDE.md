# CLAUDE.md

## Environment Startup Verification

**Default behavior:** starting the environment means starting **only infrastructure services** (database, mail, storage, etc.) — **never** start the NestJS application server unless the user explicitly asks to run/serve the project (e.g., "rode o projeto", "suba o servidor", "run the app"). The video worker is the exception: Compose starts it together with the environment, as soon as the dependencies are installed.

After starting infrastructure, always confirm the containers are up before proceeding:

```bash
docker compose ps   # all services must show status "running"
```

Then verify each infrastructure service is actually ready to accept connections — not just running:

- **PostgreSQL:** `docker compose exec db pg_isready -U streamtube` — expect `accepting connections`
- **Storage:** `docker compose exec storage wget -qO- http://127.0.0.1:8333/healthz` — expect exit code 0
- **Video worker:** `docker compose exec video-worker pgrep -af src/worker.ts` — expect the worker process. No output means it is still waiting for `npm install`; `docker compose logs video-worker` shows `Worker started` once it is up

Only start the NestJS dev server (`npm run start:dev`) when the user **explicitly** asks to run the application — never as part of "start the environment".

## Development Environment

This project runs inside Docker. Always use the container for development:

```bash
# Create the env file (first time only; Compose will not start without it)
cp .env.example .env

# Start containers
docker compose up -d

# Install dependencies (first time only)
docker compose exec nestjs-api npm install

# Create the database schema (required: synchronize is disabled).
# Run it the first time and whenever there are new migrations
docker compose exec nestjs-api npm run migration:run

# Create the bucket and its CORS rules (once per new storage volume)
docker compose exec nestjs-api npm run storage:setup

# Run the dev server (watch mode)
docker compose exec nestjs-api npm run start:dev
```

The video worker needs no command: the `video-worker` service runs `npm run start:worker:dev` (watch mode) by itself once `node_modules` is installed. **Do not run it by hand** — that starts a second worker consuming the same queues. Use `docker compose logs -f video-worker` to follow it and `docker compose restart video-worker` to restart it.

The compiled worker runs with `npm run start:worker:prod`. The worker dev script uses `node --watch` with `ts-node`, not `nest start --watch`: both containers share `dist/`, and `deleteOutDir` would make one watcher erase the other's output. It does not type-check — `npx tsc --noEmit` does.

Services:
- `nestjs-api` — NestJS API, port `3000`
- `db` — PostgreSQL 17, port `5432`, database `streamtube`, user/password `streamtube`
- `storage` — S3-compatible object storage (SeaweedFS), port `8333`
- `video-worker` — same image as `nestjs-api` (includes FFmpeg), runs the queue consumers; no port

All verification and teardown commands run on the **host machine**:

```bash
# Verify NestJS is running (expect 200 + "Hello World!")
curl http://localhost:3000

# Verify PostgreSQL is ready (runs inside the db container)
docker compose exec db pg_isready -U streamtube

# Check container logs
docker compose logs nestjs-api
docker compose logs db
docker compose logs storage

# Tear down the entire environment
docker compose down
```

## Commands

**Strict rule:** every `npm`, `npx`, `node`, `tsc`, and test command runs **inside the container**, never on the host. Running on the host causes env-var divergence (`DB_HOST` resolves to `localhost` instead of the Compose service), uses a different Node version, and produces results that do not reflect what runs in CI/prod.

### Container-only commands (always prefix with `docker compose exec nestjs-api`)

```bash
npm run start:dev                        # Dev server with hot-reload
npm run build                            # Compile to dist/
npm run start:prod                       # Run compiled build
npm run migration:run                    # Apply pending database migrations
npm run storage:setup                    # Create the bucket and its CORS rules

npm test                                 # Unit + integration tests (serial)
npm run test:watch                       # Unit + integration tests in watch mode (serial)
npm run test:cov                         # Unit + integration tests with coverage (serial)
npm run test:e2e                         # End-to-end tests (always with --runInBand)

npx tsc --noEmit                         # Type-check (required before declaring a task done)
npm run lint                             # ESLint with auto-fix
npm run format                           # Prettier formatting
```

### Host-only commands (Docker / connectivity probes)

```bash
docker compose ps
docker compose logs nestjs-api
docker compose exec db pg_isready -U streamtube
curl http://localhost:3000
```

### Test execution

Integration and e2e suites share a single test database. They **must** run serially. The `test`, `test:watch`, `test:cov` and `test:e2e` scripts already pass `--runInBand`:

```bash
docker compose exec nestjs-api npm test
docker compose exec nestjs-api npm run test:e2e
```

Parallel execution causes FK violations, deadlocks, and cross-suite contamination because suites truncate or seed shared tables concurrently.

During active development, run only the tests related to the file being changed (`npm test -- path/to/file.spec.ts`). Before declaring a task done, run the full suite — see the global `CLAUDE.md` → "Definition of Done (Technical)".

## Long-running Processes

Commands that never exit (dev server, watch modes) must be run in background in the Bash tool — otherwise the agent blocks indefinitely waiting for the process to return.

This applies to: `start:dev`, `start:prod`, `start:worker:dev`, `start:worker:prod`, `test:watch`, and any other persistent process.

## Test Type Selection

Choose the suffix by what the test really does, not by where the code under test lives. The suffix is a contract that drives Jest config (`testRegex`, parallelism), CI steps, and reader expectations.

| Suffix                  | Purpose                                                              | DB / external I/O | Location                     |
|-------------------------|----------------------------------------------------------------------|-------------------|------------------------------|
| `*.spec.ts`             | **Unit** — pure logic, all collaborators mocked                      | Forbidden         | Next to the source file      |
| `*.integration-spec.ts` | **Integration** — exercises real DB, real repositories, real modules | Required          | Next to the source file      |
| `*.e2e-spec.ts`         | **End-to-end** — full HTTP cycle via `supertest`                     | Required          | `nestjs-project/test/`       |

A test that constructs a `TypeOrmModule.forRoot`, opens a connection, or hits the `db` service **must** be `*.integration-spec.ts`, never `*.spec.ts`. A test that boots the full Nest application and makes HTTP calls **must** be `*.e2e-spec.ts`.

Conventions for **how to write** each kind of test (mocking patterns, AAA structure, override strategies for global guards, etc.) live in `.claude/rules/nestjs-testing.md` and load when you edit a test file.

## Jest Configuration

These settings are required in `package.json` (jest config) and `test/jest-e2e.json` for the project's tests to work correctly:

- `setupFiles: ["dotenv/config"]` — without this, `.env` is not loaded inside the Jest process. `DB_HOST`, `JWT_SECRET`, etc. fall back to undefined or to the host's `localhost`, breaking container-to-container DNS.
- `testRegex: '.*\\.(spec|integration-spec)\\.ts$'` — covers both unit (`*.spec.ts`) and integration (`*.integration-spec.ts`) suffixes.

Do not add new test-file suffixes; if a new test type is needed, update the regex deliberately.

## Environment File Conventions

`.env` is parsed by both Docker Compose and `dotenv` — values containing shell-special characters (`<`, `>`, `|`, `&`, spaces) **must be quoted** or rewritten:

```dotenv
# Wrong — the unquoted angle brackets are shell redirection syntax and break parsing
MAIL_FROM=StreamTube <noreply@streamtube.local>

# Right — quote the value
MAIL_FROM="StreamTube <noreply@streamtube.local>"
```

Whenever possible, prefer storing only the bare address in `.env` and composing display names in code (e.g., in `mail.config.ts`) so the file stays shell-safe.

## Build Assets

`tsc` (and therefore `nest build`) only emits compiled `.ts` files to `dist/`. Any non-TypeScript runtime asset — Handlebars templates (`.hbs`), JSON fixtures, static config files, etc. — must be declared in `nest-cli.json` under `compilerOptions.assets` (with `watchAssets: true` for dev). Without that, the file exists in `src/` but is missing in `dist/` and runtime fails only after build.

## Architecture

NestJS with standard module structure. Source lives in `src/`, compiled output in `dist/`.

- Two processes share the code: the API (`main.ts` → `AppModule`) and the video worker (`worker.ts` → `WorkerModule`). Configuration and the database connection come from `CoreModule`
- Each domain feature gets its own module (e.g., `UsersModule`, `VideosModule`) registered in `AppModule`
- Controllers handle HTTP routing; Services hold business logic; both are scoped to their module

## Videos

Video files never pass through the API: it signs temporary URLs, and the client sends and reads the files directly from the storage. The API code is in `src/videos/`, the worker code in `src/video-processing/`.

### Upload

1. `POST /videos` creates the draft (in the user's channel) and opens a multipart upload in the storage. The response carries `public_id`, `part_size_bytes`, `part_count` and `upload_expires_at`
2. `POST /videos/{publicId}/upload/parts` signs the URLs of the requested parts, up to 100 per request; each URL is valid for 1 hour
3. The client `PUT`s each part to the storage and keeps its `ETag`. To resume, `GET /videos/{publicId}/upload/parts` lists what the storage already has
4. `POST /videos/{publicId}/upload/complete` checks the parts, assembles the file, moves the video to `processing` and publishes the job — the status change and the job are committed in the same transaction

Rules:

- Up to 10GB (`10 * 1024^3` bytes), declared as `video/mp4` or `video/webm`
- Parts are 64 MiB. Every part but the last must have exactly `part_size_bytes`, and the parts must add up to the declared size; otherwise `422 INVALID_UPLOAD_PARTS`
- The upload has 24 hours to be completed. After that, signing, listing and completing answer `410 UPLOAD_EXPIRED`
- The bucket also expires multipart uploads left incomplete for 2 days (`npm run storage:setup`)

### Status

A video has two status fields, because publication and processing are independent: a video stays a draft while it is uploaded and processed, and can still be a draft after it is `ready`. A single field would mix what the owner decides with what the worker does.

- `publication_status`: `draft` when the video is created. There is no publishing route yet
- `processing_status`: `uploading` → `processing` → `ready` | `failed`

A `failed` video has a `failure_reason`:

| `failure_reason` | When | Original file |
|------------------|------|---------------|
| `UNSUPPORTED_FORMAT` | The file is not playable media: MP4 takes H.264 + AAC; WebM takes VP8, VP9 or AV1 + Opus or Vorbis. Audio is optional | Removed |
| `PROCESSING_ERROR` | Every processing attempt failed | Kept |

There is no `cancelled` or `expired` status: cancelling the upload, or letting the 24 hours run out, deletes the record (the latter on the next cleanup run).

### Routes

| Method and path | Purpose |
|-----------------|---------|
| `POST /videos` | Create the draft and start the upload |
| `POST /videos/{publicId}/upload/parts` | Sign part URLs |
| `GET /videos/{publicId}/upload/parts` | List the parts already stored |
| `POST /videos/{publicId}/upload/complete` | Finish the upload and queue the processing (`202`) |
| `DELETE /videos/{publicId}/upload` | Cancel the upload (`204`) |
| `GET /videos/{publicId}` | Status, metadata and temporary thumbnail URL |
| `GET /videos/{publicId}/playback` | Temporary streaming URL (6 hours), with Range support |
| `GET /videos/{publicId}/download` | Temporary download URL (1 hour), under the original file name |

The upload routes of an existing video answer `409 UPLOAD_NOT_IN_PROGRESS` once it has left `uploading`. Every route is rate limited per user (`src/videos/videos-throttle.ts`).

### Queues

pg-boss, in the `pgboss` schema of the same PostgreSQL. Definitions in `src/queue/queue.constants.ts`.

| Queue | Published by | Consumed by | Retries |
|-------|--------------|-------------|---------|
| `video-processing` | API, when the upload is completed | Worker: reads the metadata (FFmpeg), generates the thumbnail, sets `ready` or `failed` | 3, with backoff from 30s; each attempt may run for 30 minutes |
| `video-processing-dlq` | pg-boss, when `video-processing` runs out of retries | Worker: sets `failed` with `PROCESSING_ERROR` | 5, with backoff from 30s |
| `video-upload-cleanup` | pg-boss schedule, every hour | Worker: deletes the drafts whose upload expired | pg-boss default |

### Access

Every video route requires a JWT and serves only the owner of the video:

- Another user's video answers `404 VIDEO_NOT_FOUND`, the same as a video that does not exist, so that drafts are not revealed (`VideosService.findOwned`)
- Playback and download of a video that is not `ready` answer `409 VIDEO_NOT_READY`

## Code Conventions

- **TypeScript:** `nodenext` module resolution, `ES2023` target, `strictNullChecks` on, `noImplicitAny` off
- **Decorators:** `emitDecoratorMetadata` + `experimentalDecorators` enabled — required for NestJS DI
- **Prettier:** single quotes, trailing commas everywhere
- **ESLint:** `no-explicit-any` allowed; `no-floating-promises` and `no-unsafe-argument` are warnings

## REST Conventions

This is a RESTful API. All endpoints must follow standard REST conventions — correct HTTP methods, proper status codes, plural resource nouns, and consistent URL structure. Details are enforced via rules on controller files.
