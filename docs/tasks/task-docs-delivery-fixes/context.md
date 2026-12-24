---
kind: task
name: task-docs-delivery-fixes
sources_mtime:
  docs/decisions/technical-decisions-nestjs-tests-lint.md: "2026-12-23T17:12:35-03:00"
  docs/decisions/technical-decisions-phase-03-videos.md: "2026-12-23T10:36:18-03:00"
  docs/phases/phase-03-videos/context.md: "2026-12-23T10:36:18-03:00"
  .claude/skills/testing-guide-next-frontend/SKILL.md: "2026-12-17T20:56:54-03:00"
  .claude/skills/testing-guide-nestjs-project/SKILL.md: "2026-12-17T20:56:54-03:00"
---

# task-docs-delivery-fixes — Context

## Scope

> Ressalvas
>
> 1. next-frontend/CLAUDE.md:139 está desatualizado. Ainda diz "Object Storage (S3/MinIO) — TBD", mas o projeto usa SeaweedFS. É o ponto mais importante, porque inconsistência no CLAUDE.md consta na lista de reprova automática.
> 2. O progress.md da fase termina com "Lint: falha aceita como pendência". Isso já foi resolvido na task nestjs-tests-lint, mas quem ler só esse arquivo pode achar que o lint está quebrado.

**Escolhas do usuário:**

- Incluir no escopo `.claude/skills/testing-guide-next-frontend/references/external-systems.md:10`, que também diz "Object Storage (S3/MinIO)". É a mesma inconsistência do item 1: o projeto usa SeaweedFS.
- Corrigir também a linha 5 do mesmo `external-systems.md`, que diz que o navegador nunca fala diretamente com o Object Storage. Vale a decisão da fase 03 (`phase-03-videos/TD-02` e `TD-06`): o envio, a reprodução e o download vão direto ao storage por URLs assinadas.

## Decisions Index

_No TDs._

## Decisions Detail

_No current-scope TDs._

## Inherited Decisions Detail

### phase-03-videos/TD-01

**Recommendation:** it is maintained, covers the S3 operations that TD-02 and TD-06 need, and starts from one Compose service with environment variables only. The cost is a container that carries unused services. Because the code depends only on the S3 API, the choice is reversible.
**Libraries:** @aws-sdk/client-s3

### phase-03-videos/TD-02

**Recommendation:** it is the only option that meets the 10GB and resume requirements while keeping the strict BFF rule and keeping video traffic out of both Node processes. The cost is a longer handshake and more client logic.
**Libraries:** @aws-sdk/client-s3, @aws-sdk/s3-request-presigner

**Revisions:**
- 2026-12-23 — Video endpoints (upload handshake, status, playback, download) get their own rate limits instead of the global 10 requests per minute; the global guard stays. Rationale: `ThrottlerGuard` registered through `APP_GUARD` applies to the whole application (see the revision of `phase-02-auth/TD-08`).
- 2026-12-23 — An interrupted upload can be resumed for 24 hours; after that, the stored parts and the draft are removed. Rationale: sets the expiry window this TD left open and leaves no empty drafts behind.

### phase-03-videos/TD-03

**Recommendation:** enqueueing in the same transaction removes a whole class of stuck videos, and it follows phase 02, which used PostgreSQL instead of adding Redis. The cost is a thin hand-written NestJS integration and the ESM adjustment in Jest. Option B is a strong alternative if official NestJS support weighs more than running one less service.
**Libraries:** pg-boss

### phase-03-videos/TD-04

**Recommendation:** it gives the isolation the project plan asks for without duplicating the domain model. The cost is one more container and some discipline in module composition.
**Libraries:** —

**Revisions:**
- 2026-12-23 — "Metadados" means duration, width, height, video codec, audio codec, container and file size, all stored on the video. Rationale: clarifies a capability that did not list the fields; TD-06 already needs container and codec.

### phase-03-videos/TD-05

**Recommendation:** phase 04 already plans publication and visibility as their own flow, so separating them now avoids a migration. The cost is guarding against invalid combinations, which comes down to one rule: only a ready video can be published.
**Libraries:** —

### phase-03-videos/TD-06

**Recommendation:** it covers streaming and download with the processing this phase actually lists, and keeps video traffic out of the Node processes. The cost is a restricted set of input formats and a single quality. HLS can be added later as an extra output, since the original is kept.
**Libraries:** @aws-sdk/client-s3, @aws-sdk/s3-request-presigner

**Revisions:**
- 2026-12-23 — In phase 03 only the authenticated owner can stream or download a video; phase 04 opens access on publication. Rationale: every video is still a draft in this phase, and drafts must stay private.
- 2026-12-23 — Accepted formats: MP4 with H.264 video and AAC audio, and WebM with VP8, VP9 or AV1 video and Opus or Vorbis audio; anything else is rejected. Rationale: the original file is delivered as is, so the list is limited to common web formats.

### phase-03-videos/TD-07

**Recommendation:** it is the only option that is both short and hard to guess, and it needs no dependency. The cost is one extra unique column. The `nanoid` package would add little here: version 6 is ESM-only and its supported Node range excludes 25.
**Libraries:** —

### nestjs-tests-lint/TD-01

**Recommendation:** corrige a causa sem dependência nova nem exceção à regra, e as declarações desses mocks já precisam de revisão por causa dos `as any` do mesmo arquivo.
**Libraries:** —

## Inherited Conventions

- Backend config uses `@nestjs/config` with namespaced `registerAs(name, () => ({...}))` factories — one file per domain in `src/config/`. _(from phase 01)_
- Env variables are validated by a Joi schema in `src/config/env.validation.ts`, passed to `ConfigModule.forRoot({ validationSchema, validationOptions: { allowUnknown: true, abortEarly: false } })`. _(from phase 01)_
- Config is injected into modules via `ConfigType<typeof xxxConfig>` and `@Inject(xxxConfig.KEY)`; the same factory is importable as a plain function for non-DI contexts (e.g., TypeORM CLI). _(from phase 01)_
- `data-source.ts` loads `.env` via `import 'dotenv/config'` at the top, then imports `databaseConfig` and calls it as a plain function. _(from phase 01)_
- Database connection parameters (host, port, etc.) are sourced from a single `databaseConfig` factory — never duplicated between `AppModule` and `data-source.ts`. _(from phase 01)_
- `TypeOrmModule.forRootAsync` is used (not `forRoot`), with `imports: [ConfigModule]`, `inject: [databaseConfig.KEY]`, `useFactory` returning options including `autoLoadEntities: true`, `synchronize: false`. _(from phase 01)_

## Inherited Deferred Capabilities

_No inherited deferred capabilities._

## Non-UI / Deferred Capabilities

_None._

## Testing Requirements

### next-frontend

| Artifact type | Required layers |
|---------------|-----------------|
| **Page** — sync RSC, static, no logic | None at component level; cover only if part of a critical flow → `*.e2e-spec.ts` |
| **Page** — sync RSC composing client children | Test client children directly; cover rendered page via `*.e2e-spec.ts` |
| **Page** — async RSC (`async function Page()` with `await`) | `*.e2e-spec.ts` only — Vitest cannot render it |
| **Layout** (`layout.tsx`) | None unless it adds logic (auth gate, conditional render); else via E2E |
| **Client component** (`"use client"`) with state/handlers | `*.test.tsx` — RTL + `jsdom` docblock, mock `next/navigation`, MSW for fetch |
| **Feature component** (server, composes primitives) | Skip unit; cover via the page's E2E |
| **shadcn UI primitive** (`components/ui/*`) | None — trust the library; cover via consumers |
| **Icon** (`components/icons/*`) | None |
| **`lib/` utility / boundary module** with branching or shape assumptions | `*.test.ts` |
| **Custom hook** (`hooks/*`) | `*.test.ts(x)` with `renderHook`, `jsdom` docblock |
| **Route handler** (`app/api/**/route.ts`) — proxy or with branching | `*.integration.test.ts` with MSW (+ `*.test.ts` for extracted pure logic) |
| **Server action / middleware / error-loading-not-found / metadata** | See guide — depends on type |

### nestjs-project

| Artifact type | Required layers |
|---------------|-----------------|
| Entity (`*.entity.ts`) | Integration: constraints, defaults, `select: false` |
| Service with branching + DB | Unit: branch logic (mock repo) + Integration: DB contract |
| Service with DB only (no branching) | Integration: DB contract |
| Service with configured lib (JWT, cache) | Unit: real lib with test config |
| Service with side-effect dep (email, storage) | Integration: real capture service (Mailpit) or local adapter |
| Module with configured imports | Unit: compilation test |
| Controller | E2E only — do NOT write unit tests |
| DTO | E2E: one validation wiring test per endpoint |
| Guard (delegates to service for business logic) | E2E + Unit if complex internal logic |
| Guard (simple, delegates to Passport) | E2E only |
| Strategy (Passport) | E2E via guard |
| Pipe (custom transformation/validation) | Unit |
| Interceptor (response transform, logging) | Unit and/or E2E |
| Exception Filter | Unit + E2E |
| Middleware | E2E |
