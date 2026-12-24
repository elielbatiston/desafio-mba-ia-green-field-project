---
kind: task
name: task-nestjs-delivery-fixes
sources_mtime:
  docs/decisions/technical-decisions-phase-03-videos.md: "2026-12-23T10:36:18-03:00"
  docs/decisions/technical-decisions-nestjs-env-contract-docs.md: "2026-12-23T21:16:52-03:00"
  docs/decisions/technical-decisions-videos-edge-cases.md: "2026-12-23T18:10:51-03:00"
  docs/phases/phase-03-videos/context.md: "2026-12-23T10:36:18-03:00"
  .claude/skills/testing-guide-nestjs-project/SKILL.md: "2026-12-17T20:56:54-03:00"
---

# task-nestjs-delivery-fixes — Context

## Scope

> O principal problema é que npm test, do jeito que está escrito no critério, falha, e suíte vermelha é reprova automática. Há mais dois pontos a acertar: a seção de vídeos no CLAUDE.md e o worker, que sobe parado.
>
> Corrigir antes de entregar
>
> 1. npm test falha: 79 de 330 testes, em 15 suítes.
> - Os testes de integração rodam em paralelo no mesmo banco e um atrapalha o outro. Com npm test -- --runInBand, passam 330 de 330.
> - O README e o CLAUDE.md avisam sobre a flag, mas o avaliador pode rodar o comando puro.
> - Correção: colocar --runInBand no script test do package.json, como já foi feito no test:e2e.
>
> 2. O CLAUDE.md não tem a seção de vídeos pedida.
> - Há só menções soltas a worker, storage e fila. Faltam o fluxo de upload, o ciclo de status, as rotas, as filas e a regra de acesso só do dono.
> - Ele também aponta para o software-arch.mermaid, que ainda diz "S3 or MinIO" e fila "TBD". O código usa SeaweedFS e pg-boss.
>
> 3. O worker não processa nada só com docker compose up.
> - O container sobe, mas roda tail -f /dev/null; é preciso iniciar o processo à mão. A API já funcionava assim no projeto base, e o README avisa.
> - Mesmo assim, o critério pede o worker "subindo via docker compose". O mais seguro é dar ao serviço um command que inicie o worker.
>
> Critérios
>
> | Critério | Situação |
> |----------|----------|
> | Decisões técnicas resolvidas e justificadas (7) | ✅ |
> | Pasta da fase completa, validation.md em clean | ✅ |
> | Plano com 14 SIs, specs, Dependency Map e Deliverables | ✅ |
> | Upload de até 10GB direto ao storage, com rascunho no início | ✅ |
> | Metadados e thumbnail automáticos | ✅ com o worker iniciado |
> | URL única (public_id com índice único e nova tentativa) | ✅ |
> | Streaming com Range e download | ✅ |
> | Ciclo de status no banco | ✅ |
> | Storage, fila e worker no Compose | ⚠️ item 3 |
> | Migration e entidade ligada ao canal | ✅ |
> | npm run test:e2e | ✅ 75/75 |
> | npm test | ❌ item 1 |
> | tsc e lint | ✅ os dois com código 0 |
> | Sem commit direto na main | ✅ só merges vindos da dev |
> | CLAUDE.md com seção de vídeos | ❌ item 2 |
> | Outra ferramenta de IA | Não se aplica |
>
> Observações menores
>
> - Git Flow: os 3 commits de planejamento (f15e94f, e84dc72, 6b57a18) foram direto na dev, sem branch. Não é reprova automática, e eu não reescreveria o histórico por isso.
> - Rascunho: o status fica em dois campos: publication_status = draft e processing_status = uploading → processing → ready/failed. A decisão TD-05 justifica isso; vale explicar na seção de vídeos.
>
> O que não testei
>
> Não enviei um arquivo real de 10GB, nem rodei o fluxo completo com API e worker ligados. Nesses pontos, me baseei no código e nos testes automatizados, que usam banco, storage e FFmpeg reais.

**Escolhas do usuário:**

- A seção de vídeos completa fica em `nestjs-project/CLAUDE.md`. O `CLAUDE.md` da raiz ganha uma seção curta que aponta para ela.
- O plano abaixo foi aprovado como solução para os três itens.

**Item 1 — `npm test` em série:**

- Em `nestjs-project/package.json`, acrescentar `--runInBand` ao script `test`, e também a `test:cov` e `test:watch`, que rodam as mesmas suítes.
- Tirar o `-- --runInBand` dos comandos em `README.md` e `nestjs-project/CLAUDE.md`, e ajustar a sugestão da seção 9 de `.claude/skills/testing-guide-nestjs-project/references/gotchas.md`.

**Item 2 — documentação de vídeos:**

- Upload: `POST /videos` cria o rascunho e abre o multipart; a API assina as partes (64 MiB, URLs de 1h); o cliente envia direto ao storage; a conclusão muda o status e publica o job na mesma transação. Limite de 10GB, MP4 ou WebM, prazo de 24h.
- Status em dois campos: `publication_status` = `draft`; `processing_status` = `uploading → processing → ready | failed`. Em `failed`, `UNSUPPORTED_FORMAT` remove o arquivo original e `PROCESSING_ERROR` o mantém. Cancelar o upload ou deixar o prazo vencer apaga o registro.
- Rotas: as 8 de `src/videos/video-uploads.controller.ts` e `src/videos/videos.controller.ts`.
- Filas, conforme `src/queue/queue.constants.ts`: `video-processing`, `video-processing-dlq` e `video-upload-cleanup` (de hora em hora).
- Acesso: todas as rotas exigem JWT e só atendem o dono. Vídeo de outra pessoa responde 404 (`VideosService.findOwned`); reprodução e download antes de `ready` respondem 409.
- `docs/diagrams/software-arch.mermaid`: storage passa a SeaweedFS (S3 API) e fila a pg-boss (PostgreSQL). As relações também mudam: a API assina URLs, e o frontend envia e lê os arquivos no storage.

**Item 3 — worker iniciado pelo Compose:**

- Solução prevista para o serviço `video-worker` em `nestjs-project/compose.yaml`, ainda não executada:

  ```yaml
  init: true
  command: >
    sh -c 'until [ -f node_modules/.package-lock.json ]; do sleep 2; done;
    exec npm run start:worker:dev'
  stop_grace_period: 40s
  ```

- A espera existe porque, em um clone novo, o `docker compose up -d` vem antes do `npm install`. Sem ela, o `node --watch` falharia e só tentaria de novo quando um arquivo mudasse.
- `init` e os 40s existem para o SIGTERM chegar ao processo e o pg-boss usar os 30s que espera pelo job ativo.
- As suítes de integração usam schemas próprios do pg-boss, e as e2e já aceitam o worker em execução.
- `README.md` e `nestjs-project/CLAUDE.md` deixam de pedir o início manual do worker, que criaria um segundo processo. A regra de não iniciar o worker junto com o ambiente e a verificação do container também mudam.
- A API continua com início manual.

**Verificação esperada na implementação:**

- Com o worker ligado, `npm test` e `npm run test:e2e` passam sem flags extras; `npx tsc --noEmit` e `npm run lint` saem com código 0.
- Em uma cópia limpa, com projeto Compose isolado e seguindo o README, o worker inicia sozinho depois do `npm install`.
- Com API e worker ligados, um MP4 pequeno enviado pela API chega a `ready` com metadados e thumbnail.
- `docker compose stop video-worker` encerra o processo sem esperar o limite de 40s.

**Fora do escopo:** o histórico do Git, o envio de um arquivo real de 10GB e a menção a "S3/MinIO — TBD" em `next-frontend/CLAUDE.md:139`, que fica para uma tarefa separada.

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

### nestjs-env-contract-docs/TD-01

**Recommendation:** é a menor mudança que mantém `openapi-docs-nestjs/TD-01` e não deixa artefato novo para sincronizar. O custo fica no teste, que passa a executar o script em um processo separado.
**Libraries:** @nestjs/swagger, ts-node

### videos-edge-cases/TD-01

**Recommendation:** remove a contradição sem configuração nova, e nenhum upload válido perde funcionalidade, porque o tamanho da parte é definido pela API.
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
