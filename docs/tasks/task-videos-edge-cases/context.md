---
kind: task
name: task-videos-edge-cases
sources_mtime:
  docs/decisions/technical-decisions-videos-edge-cases.md: "2026-12-23T17:31:52-03:00"
  docs/decisions/technical-decisions-phase-03-videos.md: "2026-12-23T10:36:18-03:00"
  docs/decisions/technical-decisions-phase-02-auth.md: "2026-12-23T10:36:18-03:00"
  docs/phases/phase-03-videos/context.md: "2026-12-23T10:36:18-03:00"
  .claude/skills/testing-guide-nestjs-project/SKILL.md: "2026-12-17T20:56:54-03:00"
---

# task-videos-edge-cases — Context

## Scope

> Comportamento da aplicação:
> - A conclusão do upload aceita até 10.000 partes no contrato, mas o limite de 100 kB do corpo da requisição barra antes disso.
> - A listagem de partes deve retornar 500 se o upload já foi montado no storage e o vídeo continua como uploading.
> - Partes intermediárias menores que 5 MiB provavelmente também resultam em 500.
> - O download usa o tipo de arquivo declarado no upload, não o detectado no processamento.
> - Uma falha no processamento depois de a thumbnail ser salva deixa esse arquivo sobrando no storage.

## Decisions Index

| Ref | Source | Scope | Topic | Status | Decision | Libraries |
|-----|--------|-------|-------|--------|----------|-----------|
| videos-edge-cases/TD-01 | ad-hoc | Backend | Número máximo de partes na conclusão do upload | decided | A (Limite derivado do tamanho do arquivo) | — |

_Source files:_

- videos-edge-cases — `docs/decisions/technical-decisions-videos-edge-cases.md` (scope_type: ad-hoc, related_phases: [3])

## Decisions Detail

### videos-edge-cases/TD-01

**Recommendation:** remove a contradição sem configuração nova, e nenhum upload válido perde funcionalidade, porque o tamanho da parte é definido pela API.
**Libraries:** —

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

### phase-02-auth/TD-01

**Recommendation:** Argon2id — For a greenfield project in 2026, Argon2id is the OWASP-recommended choice. The native build dependency is a one-time Docker setup cost. The project has no legacy constraints favoring bcrypt. OWASP minimum: 19MiB memory, 2 iterations.

**Libraries:** `argon2@^0.41.x`

### phase-02-auth/TD-02

**Recommendation:** @nestjs/passport — The project plan includes only email/password auth for now, but the plugin architecture costs little and future phases may add social login. Aligns with official NestJS docs, making onboarding and maintenance easier.

**Note:** Decision deliberately diverged from the Recommendation during implementation — custom guards were preferred over `@nestjs/passport` to keep the dependency surface smaller; social login is not on the near-term roadmap, so the plugin-architecture benefit did not justify the extra abstraction layer.

**Libraries:** `@nestjs/jwt@^11.0.0`

### phase-02-auth/TD-03

**Recommendation:** Refresh Token Rotation — Provides the strongest security model with automatic theft detection. The DB write overhead is acceptable for a video platform (auth refresh is infrequent vs. video operations). PostgreSQL is already in the stack, so no new infrastructure needed. Race conditions can be mitigated with a short grace period for the old token.

**Libraries:** —

### phase-02-auth/TD-04

**Recommendation:** Random Opaque Tokens in DB — Revocability is important: when a user requests a new password reset, previous tokens should be invalidated. The DB table is trivial to implement, and the tokens table can also serve future needs (e.g., API keys). Keeps email tokens decoupled from the JWT auth system.

**Libraries:** —

### phase-02-auth/TD-05

**Recommendation:** @nestjs-modules/mailer — Best NestJS integration with minimal boilerplate. Supports SMTP (matching the architecture diagram), works with MailHog/Mailpit for local development without external dependencies, and scales to any SMTP provider in production. Template engine support (Handlebars) simplifies email formatting. No vendor lock-in.

**Libraries:** `@nestjs-modules/mailer@^2.x`, `handlebars@^4.x`

### phase-02-auth/TD-06

**Recommendation:** class-validator + class-transformer — This is a backend-only project (no shared schemas with frontend), so Zod's single-source-of-truth advantage is less impactful. class-validator is the documented NestJS approach, and the project already uses decorators extensively (TypeORM entities, NestJS DI). Fewer integration surprises with NestJS 11.

**Libraries:** `class-validator@^0.14.x`, `class-transformer@^0.5.x`

### phase-02-auth/TD-07

**Recommendation:** Custom Domain Exception Filter — Provides machine-readable error codes that the Next.js frontend can switch on, without the overhead of RFC 9457's URI-based type system. The project is single-consumer (first-party frontend), so a simple `{ statusCode, error, message }` format with domain codes balances clarity and simplicity. The custom filter cost is low — two small files.

**Libraries:** —

### phase-02-auth/TD-08

**Recommendation:** @nestjs/throttler — Native NestJS integration is decisive: the guard system allows scoping rate limiting to `AuthModule` only via module-level `APP_GUARD`, with `@SkipThrottle()` for exemptions. The project is single-instance with no distributed requirements, so in-memory storage is sufficient. Using express-rate-limit would bypass NestJS's DI and guard lifecycle for no clear benefit.

**Libraries:** `@nestjs/throttler@^6.x`

**Revisions:**
- 2026-12-23 — The global guard stays, and modules with a different request profile set their own limits per endpoint, starting with the phase 03 video endpoints. Rationale: a guard registered through `APP_GUARD` applies to the whole application even when declared in `AuthModule`, contrary to the scoping described in the Recommendation.

### phase-02-auth/TD-09

**Recommendation:** Opaque — Since DB lookup is mandatory (TD-03), JWT signature adds no security value. Opaque tokens are shorter, leak no data, and are simpler to generate.

**Note:** Decision deliberately diverged from the Recommendation — JWT was kept to reuse the access-token signing/verification infrastructure (`@nestjs/jwt`), trading token size and base64-readability for a single token format across the codebase.

**Libraries:** `@nestjs/jwt@^11.0.0`

### phase-02-auth/TD-10

**Recommendation:** The platform is a video sharing service with URL-based channel handles. A strict `[a-z0-9_]` allowlist is the simplest and most portable choice: no extra dependencies, no edge cases around hyphen positioning, and the `user_<random>` fallback provides a valid handle even for extreme email prefixes. Hyphens can always be added in a future iteration if user feedback justifies it.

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
