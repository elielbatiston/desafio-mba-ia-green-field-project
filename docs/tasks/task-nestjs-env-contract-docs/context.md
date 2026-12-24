---
kind: task
name: task-nestjs-env-contract-docs
sources_mtime:
  docs/decisions/technical-decisions-nestjs-env-contract-docs.md: "2026-12-23T18:36:02-03:00"
  docs/decisions/technical-decisions-openapi-docs-nestjs.md: "2026-12-17T20:56:54-03:00"
  docs/decisions/technical-decisions-next-frontend-openapi-typing.md: "2026-12-17T20:56:54-03:00"
  docs/decisions/technical-decisions-phase-03-videos.md: "2026-12-23T10:36:18-03:00"
  docs/phases/phase-03-videos/context.md: "2026-12-23T10:36:18-03:00"
  .claude/skills/testing-guide-nestjs-project/SKILL.md: "2026-12-17T20:56:54-03:00"
---

# task-nestjs-env-contract-docs — Context

## Scope

> **Vale corrigir**
>
> 1. `.env.example` quebra o Docker Compose: a linha 23 (`MAIL_FROM`) faz o `docker compose --env-file .env.example config` falhar. Quem copiar o arquivo para `.env` não sobe o ambiente. A correção é envolver o valor inteiro em aspas simples.
> 2. `openapi.json` incompleto: os DTOs de entrada saem sem propriedades, tanto os de vídeo quanto os de autenticação. Precisa ser corrigido antes de o frontend consumir o contrato.
> 3. `README.md` desatualizado: ainda diz que worker, storage e fila estão "planejados", cita MinIO (o projeto usa SeaweedFS) e não explica o `storage:setup` nem como iniciar o worker.
>
> **Menores**
>
> 4. O `nestjs-project/CLAUDE.md` diz que `test:e2e` já usa `--runInBand`, mas o script não usa. Foi isso que causou as falhas acima.
> 5. No `compose.yaml`, o `nestjs-api` não declara `depends_on` do `storage`.
> 6. Os itens de "Deliverables" em `phase-03-videos.md` continuam desmarcados.
>
> **Escolha do usuário para o item 2:** manter `openapi-docs-nestjs/TD-01` e fazer o `openapi:export` aplicar o CLI plugin do `@nestjs/swagger`, sem anotar os DTOs de entrada com `@ApiProperty`.

## Decisions Index

| Ref | Source | Scope | Topic | Status | Decision | Libraries |
|-----|--------|-------|-------|--------|----------|-----------|
| nestjs-env-contract-docs/TD-01 | ad-hoc | Backend | Como o openapi:export aplica o CLI plugin do @nestjs/swagger | decided | A (Plugin no ts-node) | @nestjs/swagger, ts-node |

_Source files:_

- nestjs-env-contract-docs — `docs/decisions/technical-decisions-nestjs-env-contract-docs.md` (scope_type: ad-hoc, related_phases: [3])

## Decisions Detail

### nestjs-env-contract-docs/TD-01

**Recommendation:** é a menor mudança que mantém `openapi-docs-nestjs/TD-01` e não deixa artefato novo para sincronizar. O custo fica no teste, que passa a executar o script em um processo separado.
**Libraries:** @nestjs/swagger, ts-node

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

### openapi-docs-nestjs/TD-01

**Recommendation:** `@nestjs/swagger` — é a única opção que preserva as decisões anteriores (`class-validator` em TD-06 de phase-02-auth) sem re-platform; o CLI plugin com `classValidatorShim: true` aproveita os decoradores `class-validator` existentes para inferir schemas, mantendo o boilerplate baixo. Nestia tem mérito técnico real mas o custo de migração do stack de validação inviabiliza-a sem uma decisão upstream de supersede de TD-06. Manual authoring é descartado.
**Libraries:** @nestjs/swagger

**Revisions:**
- 2026-05-12 — Esclarece que o CLI plugin (`classValidatorShim: true`) cobre apenas inferência de schemas de DTOs a partir de `class-validator`; documentação de operações, respostas tipadas por status code, contratos de erro (alinhados ao envelope de phase-02-auth/TD-07) e exemplos exigem decoradores explícitos (`@ApiOperation`, `@ApiResponse`, `@ApiBody`, `@ApiParam`, `@ApiQuery`, `@ApiExtraModels`). _Rationale:_ openapi.json gerado pelo bootstrap atual está genérico — sem detalhes de parâmetros, schemas de retorno por status, nem contratos de erro — porque a base instalada se apoiou só na introspecção automática. Esta revisão fixa que enriquecimento via decoradores explícitos faz parte da Option A escolhida, não é trabalho fora do escopo do TD.

### openapi-docs-nestjs/TD-02

**Recommendation:** Ambos — o custo marginal sobre Option A é apenas um npm script (~15 linhas) e o benefício é uma fundação correta para futura integração FE (codegen offline) sem perder a UI interativa que dev/QA usam. Option B sozinho pune a experiência de desenvolvimento em dev/local; Option A sozinho compromete o pipeline de codegen futuro. Combinar é dominante.
**Libraries:** —

### openapi-docs-nestjs/TD-03

**Recommendation:** Apenas em dev/staging — alinha com a postura defensiva já estabelecida em phase 02 e não compromete consumidores legítimos (o `openapi.json` commitado em TD-02 cumpre o papel de "spec consultável fora da UI"). Re-abrir como Option A ou C é trivial no futuro se um caso de uso de API pública aparecer.
**Libraries:** —

### next-frontend-openapi-typing/TD-01

**Recommendation:** `openapi-typescript` + `openapi-fetch`. Three reinforcing reasons. (1) **Strict BFF makes the SDK surface valueless on the client.** Only Route Handlers ever call the upstream Nest; they already use `fetch` (Next 16's caching extensions sit on top of native `fetch`); a generated SDK adds a third client style to learn for zero functional gain. (2) **Types-first matches the rest of the FE foundation.** Env validation is Zod-derived types; component variants are `cva` types; both are TS-first with zero generated runtime. `paths` is the natural extension — one `.d.ts` file imported wherever the contract is touched. (3) **MSW typing is solved by the same `paths` symbol.** Hand-written handlers in `mocks/handlers.ts` type their resolver returns off `paths["/videos"]["get"]["responses"][200]`, giving the contract guarantee without orval/kubb's verbose generated handlers (which would be overridden per-test anyway). The marginal cost of adding `openapi-fetch` (~6KB, server-side only) is small enough that we recommend the **types + thin-client** pair, not types alone — `openapi-fetch` removes the `fetch(API_URL + path, { method, headers, body })` boilerplate in each Route Handler while staying within the BFF model. Options B/C/D may be revisited if (a) client-side data-fetching enters the stack with TanStack Query and per-endpoint hooks are wanted, or (b) the API grows beyond ~20 operations and per-call boilerplate becomes painful.
**Libraries:** openapi-typescript, openapi-fetch

### next-frontend-openapi-typing/TD-02

**Recommendation:** committed local copy + repo-root sync script. Three reasons. (1) **Preserves the compose-stack independence** that `next-frontend-config-base/TD-03` Context calls out as the current architecture — neither subproject's compose file references the other. (2) **Drift is eliminated structurally when paired with TD-03's CI freshness check** — the check runs the sync script and asserts no diff on either `openapi.json` or `types.gen.ts`, so a backend PR that forgets to re-sync fails CI with a clear message. (3) **The committed local file is a real artifact in PR review** — reviewers see the contract change in `next-frontend/openapi.json`'s diff at the same time as the backend change, doubling the visibility (an `openapi.json`-only diff in a feature PR is a red flag for accidental drift). Option A is acceptable as a pre-CI fallback; Option C is rejected because the cross-stack file dependency in `docker-compose.yaml` introduces coupling that the current architecture explicitly avoids, and the "no drift" gain over B is small once TD-03 lands.
**Libraries:** —

### next-frontend-openapi-typing/TD-03

**Recommendation:** committed + CI freshness check. It is the only option that makes contract drift _both_ visible (in PR diffs) _and_ impossible to merge accidentally (CI fail). The complexity premium over Option A is one CI step. Option B's "no committed artifacts" purity is poorly paid for in a monorepo where the cross-subproject build coupling becomes a real ergonomic cost, and it wastes the PR visibility that TD-02 Option B's committed `openapi.json` is specifically designed to deliver. Option A is acceptable as a temporary state until the CI pipeline lands; downgrading from C to A is reversible (just remove the CI step) but upgrading to C later requires explaining `types.gen.ts` history in a separate commit. Start at C. Apply the same script-and-check pattern to any future generated artifact (e.g., if `openapi-fetch` is wrapped, the wrapper file is hand-written; the only generated artifact remains `types.gen.ts`).
**Libraries:** —

### next-frontend-openapi-typing/TD-04

**Recommendation:** single `lib/api/contracts.ts` with explicit aliases. It is the only option that (i) handles pass-through and reshape with the same mechanism, (ii) gives a single grep target for "what shape does the BFF expose", and (iii) decouples Component imports from App Router file paths (Components import `from "@/lib/api/contracts"`, not `from "@/app/api/videos/route"`). Option B is theoretically minimal but fragile against Next's actual RSC/Client/Route-Handler typing; Option C scatters the contract surface and creates drift opportunities. The "long file" concern is bounded — for the scope of StreamTube, the BFF will likely have <30 contract aliases at peak; sectioning by feature header comments is sufficient. Make `lib/api/contracts.ts` the only file that imports `paths` from `types.gen.ts` (lintable later); every other consumer imports from `contracts.ts`.
**Libraries:** —

### next-frontend-openapi-typing/TD-05

**Recommendation:** hand-written, typed via `paths`. Reasons: (1) **Determinism over auto-generation** — BFF integration tests assert on specific values; randomized fixtures are anti-helpful. (2) **Coherence with TD-01 recommendation** — `openapi-typescript`'s `paths` type is the single contract anchor; reusing it in MSW handlers means "spec ↔ handler ↔ assertion" is one type chain. (3) **Scale fit** — Phase 02 introduces few endpoints; the manual cost is negligible at this stage. If the API grows to dozens of endpoints and authoring overhead becomes real, this TD can be superseded with a Kubb-or-hey-api MSW plugin without touching TD-01's `paths` import sites (the generator just produces additional handler files; the existing manual handlers stay valid). Option B locks the project into a heavier TD-01 choice for marginal mock-authoring savings; Option C is Option A with an unnecessary detour.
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
