---
kind: phase
name: phase-03-videos
test_specs_aware: true
sources_mtime:
  docs/phases/phase-03-videos/context.md: "2026-12-23T09:01:56-03:00"
  docs/phases/phase-03-videos/library-refs.md: "2026-12-23T09:01:56-03:00"
  docs/decisions/technical-decisions-phase-03-videos.md: "2026-12-23T09:01:14-03:00"
  docs/decisions/technical-decisions-openapi-docs-nestjs.md: "2026-12-17T20:56:54-03:00"
  docs/decisions/technical-decisions-next-frontend-config-base.md: "2026-12-17T20:56:54-03:00"
---

# Phase 03 — Upload e Processamento de Vídeos

## Objective

Entregar no backend o ciclo completo do vídeo — upload de até 10GB direto para o storage com pré-cadastro como rascunho, processamento automático em segundo plano (duração, metadados e thumbnail), URL única por vídeo, streaming e download — sem que os bytes do vídeo passem pela API.

---

## Step Implementations

### SI-03.1 — Validar pg-boss no Projeto CommonJS

**Description:** Instala as bibliotecas da fase e prova que o pg-boss, que é ESM-only, carrega e roda neste projeto CommonJS. Vem primeiro porque um resultado negativo invalida `phase-03-videos/TD-03` e tudo o que depende da fila.

**Technical actions:**

1. Instalar em `nestjs-project`, dentro do container: `pg-boss@^12.43.0`, `@aws-sdk/client-s3@^3.1196.0` e `@aws-sdk/s3-request-presigner@^3.1196.0` (per `phase-03-videos/TD-01`, `phase-03-videos/TD-02`, `phase-03-videos/TD-03`)
2. Criar `src/queue/pg-boss.integration-spec.ts` — import estático de `PgBoss`, `start()` em um schema de teste, `createQueue`, `send`, consumo do job, `stop()` e remoção do schema
3. Se o Jest 30.3.0 instalado recusar o `require` de ESM, atualizar o Jest dentro da major 30 e repetir. Se ainda falhar, parar a implementação e reabrir `phase-03-videos/TD-03`, sem contornar com mock
4. Conferir o carregamento também no build compilado (`npm run build`) e via `ts-node`, os dois caminhos usados pela API e pelo worker

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| pg-boss no Jest e no PostgreSQL do projeto | Integration: ciclo completo de um job | `src/queue/pg-boss.integration-spec.ts` |

**Dependencies:** none

**Acceptance criteria:**

- Um job publicado em uma fila de teste é consumido uma vez, com o mesmo payload, no PostgreSQL do projeto
- As tabelas do pg-boss ficam em schema próprio — o schema `public` não ganha nenhuma tabela
- O processo encerra sozinho depois de `stop()`, sem conexão aberta

---

### SI-03.2 — Configurar Storage, Container do Worker e Variáveis de Ambiente

**Description:** Sobe no Docker Compose o SeaweedFS e o container do worker, e cria o namespace de configuração do storage.

**Technical actions:**

1. Adicionar o serviço `storage` ao `compose.yaml` — imagem `chrislusf/seaweedfs` com versão fixada, porta `8333`, volume nomeado em `/data`, `AWS_ACCESS_KEY_ID` e `AWS_SECRET_ACCESS_KEY` vindos de `STORAGE_ACCESS_KEY_ID` e `STORAGE_SECRET_ACCESS_KEY`, e healthcheck em `/healthz` (per `phase-03-videos/TD-01`)
2. Adicionar `ffmpeg` ao `Dockerfile.dev` e o serviço `video-worker` ao `compose.yaml`, com a mesma imagem e dependência de `db` e `storage` saudáveis. A imagem de desenvolvimento é compartilhada para a suíte completa rodar em um só container; em execução, só o worker usa o FFmpeg (per `phase-03-videos/TD-04`)
3. Criar `src/config/storage.config.ts` com `registerAs('storage', ...)` — `STORAGE_ENDPOINT` (`http://storage:8333`), `STORAGE_PUBLIC_ENDPOINT` (`http://localhost:8333`), `STORAGE_REGION` (`us-east-1`), `STORAGE_BUCKET` (`streamtube-videos`), `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY`, `STORAGE_CORS_ALLOWED_ORIGINS` (`http://localhost:3001`) (per `phase-01-configuracao-base/TD-03`)
4. Atualizar `src/config/env.validation.ts` e `.env.example` — as duas chaves de acesso são obrigatórias; as demais têm o default acima. O endpoint público usa `localhost` de propósito: ele é lido pelo navegador, não por outro container (per `phase-01-configuracao-base/TD-02`)

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `envValidationSchema` | Integration: chaves obrigatórias e defaults do storage | `src/config/env.validation.integration-spec.ts` |
| `storageConfig` | Unit: leitura das variáveis, lista de origens | `src/config/storage.config.spec.ts` |

**Dependencies:** none

**Acceptance criteria:**

- `docker compose up -d` deixa `db`, `storage` e `video-worker` em execução, com `storage` saudável
- `GET http://localhost:8333/healthz` retorna `200` a partir do host
- `ffmpeg -version` e `ffprobe -version` respondem no container `video-worker`
- Iniciar a aplicação sem `STORAGE_ACCESS_KEY_ID` falha com erro de validação que cita a variável
- Os objetos gravados continuam disponíveis depois de recriar o container `storage`

---

### SI-03.3 — Criar StorageModule

**Description:** Isola todo o acesso ao object storage em um módulo que usa apenas a API S3, para que trocar o servidor seja só configuração.

**Technical actions:**

1. Criar `src/storage/storage.module.ts` com dois `S3Client` — um para o endpoint interno (tráfego da API e do worker) e outro para o público (só assina URLs do navegador, porque o host entra na assinatura). Ambos com `forcePathStyle: true` e `requestChecksumCalculation: 'WHEN_REQUIRED'` (per `phase-03-videos/TD-01`)
2. Criar `src/storage/storage.service.ts` com as operações de multipart: iniciar, assinar um lote de partes, listar partes percorrendo todas as páginas, concluir e abortar (per `phase-03-videos/TD-02`)
3. Adicionar ao `StorageService` as operações de objeto: gravar, consultar tamanho, remover e assinar `GET` público ou interno. No download, enviar `ResponseContentDisposition` com o nome original codificado conforme a RFC 5987 (per `phase-03-videos/TD-06`)
4. Criar `src/storage/setup-storage.ts` e o script `npm run storage:setup`, idempotente: cria o bucket privado, aplica CORS (`PUT`, `GET` e `HEAD` para `STORAGE_CORS_ALLOWED_ORIGINS`, expondo `ETag`) e a regra que aborta multipart incompleto após 2 dias. A regra é só uma rede de segurança; o prazo de 24 horas é cumprido em SI-03.12

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `StorageService` | Integration: multipart completo, retomada, URLs assinadas, `Range` e `Content-Disposition` contra o SeaweedFS real | `src/storage/storage.service.integration-spec.ts` |
| `setup-storage` | Integration: bucket, CORS e regra de expiração; segunda execução sem erro | `src/storage/setup-storage.integration-spec.ts` |
| `StorageModule` | Unit: compilação do módulo | `src/storage/storage.module.spec.ts` |

Os testes que acessam URLs assinadas usam o endpoint interno também como público, porque `localhost:8333` não é alcançável de dentro do container.

**Dependencies:** SI-03.1 — bibliotecas instaladas; SI-03.2 — serviço e configuração do storage

**Acceptance criteria:**

- Um arquivo enviado em duas partes por URLs assinadas é lido de volta com conteúdo idêntico
- `GET` em URL assinada com `Range: bytes=0-99` retorna `206` com 100 bytes
- `GET` em URL de download retorna `Content-Disposition: attachment` com o nome original, inclusive com acentos e aspas
- `GET` em um objeto sem assinatura, ou com assinatura vencida, retorna `403`
- Uma resposta a `PUT` vindo de `http://localhost:3001` expõe o cabeçalho `ETag` ao navegador
- Rodar `npm run storage:setup` duas vezes termina com sucesso e a mesma configuração

---

### SI-03.4 — Criar QueueModule com Enfileiramento Transacional

**Description:** Integra o pg-boss ao NestJS e permite publicar um job dentro de uma transação do TypeORM, o motivo principal da escolha em `phase-03-videos/TD-03`.

**Technical actions:**

1. Criar `src/queue/queue.constants.ts` — nomes e opções das filas conforme `Events/Messages`
2. Criar `src/queue/queue.module.ts` — provider do `PgBoss` com a conexão de `databaseConfig`, em dois papéis: `producer` (API, com `supervise: false` e `schedule: false`) e `worker` (manutenção e agendamento ligados). Registrar o evento `error` no log (per `phase-03-videos/TD-03`, `phase-03-videos/TD-04`)
3. Iniciar o pg-boss na subida do módulo, criar as filas de forma idempotente, com a `video-processing-dlq` antes da `video-processing`, e chamar `stop()` no encerramento
4. Criar `src/queue/typeorm-boss-db.ts` — adaptador que implementa `executeSql` sobre o cliente `pg` do `QueryRunner` da transação, e não sobre `manager.query()`, que devolve outro formato
5. Criar `src/queue/queue.service.ts` — `enqueue(queue, data, manager)`, que publica usando a transação recebida

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `typeorm-boss-db` | Integration: commit grava o job, rollback descarta | `src/queue/typeorm-boss-db.integration-spec.ts` |
| `QueueService` | Integration: publicação e opções das filas | `src/queue/queue.service.integration-spec.ts` |
| `QueueModule` | Unit: compilação nos dois papéis | `src/queue/queue.module.spec.ts` |

**Dependencies:** SI-03.1 — pg-boss validado no projeto

**Acceptance criteria:**

- Uma transação que grava uma linha e publica um job, quando confirmada, deixa os dois no banco
- A mesma transação, quando desfeita, não deixa nem a linha nem o job
- Um job que falha 4 vezes aparece em `video-processing-dlq` com o mesmo payload
- Subir a API e o worker ao mesmo tempo em um banco vazio cria o schema do pg-boss sem erro
- Encerrar a aplicação libera as conexões do pg-boss com o PostgreSQL

---

### SI-03.5 — Criar Entidade Video e Migration

**Description:** Persiste o vídeo com os dois eixos de estado, os metadados e os dados do upload, ligado ao canal do dono.

**Technical actions:**

1. Criar `src/videos/entities/video.entity.ts` com os campos, enums e índices de `Data Model → Video`, incluindo `upload_id` com `select: false` e o transformer de `size_bytes` (per `phase-03-videos/TD-04`, `phase-03-videos/TD-05`, `phase-03-videos/TD-07`)
2. Adicionar `videos` (`@OneToMany`) a `src/channels/entities/channel.entity.ts` e o `@ManyToOne` correspondente em `Video`
3. Gerar a migration `CreateVideos` pela CLI do TypeORM e revisar o SQL
4. Criar `src/videos/videos.module.ts` com `TypeOrmModule.forFeature([Video])` e registrá-lo em `AppModule`
5. Incluir `Video` na lista de entidades dos testes que já usam `Channel` e a tabela `videos`, antes de `channels`, em `cleanAllTables` (`src/test/create-test-data-source.ts`)

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `Video` | Integration: constraints, defaults, `select: false`, `size_bytes` como número | `src/videos/entities/video.entity.integration-spec.ts` |
| Migration `CreateVideos` | Integration: aplicar e reverter | `src/database/migrations.integration-spec.ts` |
| `VideosModule` | Unit: compilação do módulo | `src/videos/videos.module.spec.ts` |

**Dependencies:** none

**Acceptance criteria:**

- `npm run migration:run` cria a tabela `videos` com os índices previstos, e `npm run migration:revert` a remove junto com os tipos enum
- Inserir dois vídeos com o mesmo `public_id` falha por violação de unicidade
- Um vídeo criado só com os campos obrigatórios nasce com `processing_status = uploading` e `publication_status = draft`
- Um vídeo com `size_bytes = 10737418240` é lido de volta com o mesmo valor numérico
- Uma consulta padrão não devolve `upload_id`

---

### SI-03.6 — Implementar Início, Retomada e Cancelamento do Upload

**Description:** Cria o rascunho com ID público único, assina e lista as partes e cancela o upload, sempre restrito ao dono.

**Technical actions:**

1. Criar `src/videos/public-id.util.ts` — `randomBytes(8)` em base64url, que resulta em 11 caracteres (per `phase-03-videos/TD-07`). Extrair de `ChannelsService` para `src/common/database/pg-error.util.ts` a checagem de violação de unicidade, agora usada pelos dois módulos
2. Adicionar a `src/common/exceptions/domain.exception.ts` as exceções dos cinco códigos do `Error Catalog` (per `phase-02-auth/TD-07`)
3. Criar `src/videos/videos.service.ts` com a busca por `public_id` e dono (`channels.user_id`), que lança `VIDEO_NOT_FOUND` tanto para vídeo inexistente quanto para vídeo de outro usuário (per `phase-03-videos/TD-06`)
4. Criar `src/videos/video-uploads.service.ts` com o início: gera o `id`, abre o multipart e grava o rascunho no canal do usuário, com partes de 64 MiB e `upload_expires_at` em 24 horas. Repete com outro `public_id` em caso de colisão e aborta o multipart se o insert falhar (per `phase-03-videos/TD-02`)
5. Adicionar assinatura em lote, listagem de partes e cancelamento, todos com checagem de estado; assinar e listar também checam o prazo. O cancelamento remove a linha e depois aborta o multipart

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `public-id.util` | Unit: tamanho e alfabeto | `src/videos/public-id.util.spec.ts` |
| `VideoUploadsService` | Unit: colisão de ID, insert com falha, estado e prazo | `src/videos/video-uploads.service.spec.ts` |
| `VideoUploadsService` | Integration: banco e storage reais | `src/videos/video-uploads.service.integration-spec.ts` |
| `VideosService` | Integration: busca restrita ao dono | `src/videos/videos.service.integration-spec.ts` |

**Dependencies:** SI-03.3 — operações de multipart; SI-03.5 — entidade `Video`

**Acceptance criteria:**

- Iniciar um upload de 10737418240 bytes grava um rascunho com `part_size_bytes = 67108864`, e o total calculado é de 160 partes
- Uma colisão de `public_id` não chega ao usuário — o vídeo é criado com outro ID
- Uma falha ao gravar o rascunho não deixa multipart aberto no storage
- Depois de enviar parte das partes, a listagem devolve exatamente as recebidas, com `etag` e tamanho
- Pedir a assinatura de uma parte acima do total resulta em `INVALID_UPLOAD_PARTS`, e depois do prazo resulta em `UPLOAD_EXPIRED`
- Cancelar remove o rascunho do banco e as partes do storage

---

### SI-03.7 — Implementar Conclusão do Upload com Enfileiramento

**Description:** Fecha o arquivo no storage e coloca o vídeo em processamento sem que o banco e a fila possam divergir.

**Technical actions:**

1. Adicionar a conclusão ao `VideoUploadsService` — antes de fechar o multipart, comparar as partes informadas com as listadas pelo storage e a soma dos tamanhos com `size_bytes`; qualquer diferença lança `INVALID_UPLOAD_PARTS` e mantém o upload aberto (per `phase-03-videos/TD-02`)
2. Fechar o multipart no storage e, em uma única transação, mudar o vídeo de `uploading` para `processing` com update condicional, limpar `upload_id` e publicar `video-processing` via `QueueService` (per `phase-03-videos/TD-03`, `phase-03-videos/TD-05`)
3. Tratar a repetição após falha parcial: se o multipart não existe mais, mas o objeto existe com o tamanho esperado, seguir direto para a transação. O storage não participa do rollback do banco, então esse caso pode acontecer

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `VideoUploadsService` (conclusão) | Unit: partes divergentes, repetição, estado e prazo | `src/videos/video-uploads-complete.service.spec.ts` |
| `VideoUploadsService` (conclusão) | Integration: transação com banco, fila e storage reais | `src/videos/video-uploads-complete.service.integration-spec.ts` |

**Dependencies:** SI-03.4 — enfileiramento transacional; SI-03.6 — upload iniciado

**Acceptance criteria:**

- Concluir com todas as partes deixa o vídeo em `processing` e exatamente um job em `video-processing` com o seu `video_id`
- Concluir com uma parte faltando resulta em `INVALID_UPLOAD_PARTS`; enviar a parte e concluir de novo funciona
- Se a publicação do job falhar, o vídeo continua em `uploading`, e repetir a conclusão funciona
- Duas conclusões simultâneas do mesmo vídeo geram um só job; a segunda resulta em `UPLOAD_NOT_IN_PROGRESS`

---

### SI-03.8 — Expor Endpoints de Upload

**Description:** Publica o handshake de upload na API, com validação, limites próprios de requisição e contrato OpenAPI.

**Route:** POST /videos, POST /videos/{publicId}/upload/parts, GET /videos/{publicId}/upload/parts, POST /videos/{publicId}/upload/complete, DELETE /videos/{publicId}/upload
**Test Specs:** see `docs/specs/video-uploads.plan.md`
**Authorization:** Authenticated em `POST /videos`; Owner nos demais

**Technical actions:**

1. Criar os DTOs de entrada em `src/videos/dto/` — início, assinatura de partes e conclusão — com `class-validator` e as regras de `API Contracts` (per `phase-02-auth/TD-06`)
2. Criar os DTOs de resposta com `@ApiProperty` em cada campo, sem expor `id`, `storage_key` nem `upload_id`
3. Criar `src/videos/video-uploads.controller.ts` com as cinco rotas, os status `201`, `200`, `202` e `204` do contrato e a documentação `@nestjs/swagger` de cada resposta (per `openapi-docs-nestjs/TD-01`)
4. Criar `src/videos/videos-throttle.ts` com os limites da tabela de `API Contracts` e contagem por `request.user.sub`, aplicados com `@Throttle({ default: { limit, ttl, getTracker } })`. O `ThrottlerGuard` global não muda (per `phase-03-videos/TD-02`)
5. Regerar `openapi.json` com `npm run openapi:export` (per `openapi-docs-nestjs/TD-02`)

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `videos-throttle` | Unit: contagem por usuário | `src/videos/videos-throttle.spec.ts` |

Os cenários E2E das rotas ficam na spec externa indicada em `Test Specs`. Os testes E2E existentes que sobem o `AppModule` passam a depender do serviço `storage` configurado.

**Dependencies:** SI-03.7 — conclusão do upload

**Acceptance criteria:**

- `POST /videos` com `video/mp4` e tamanho válido retorna `201` com `public_id` de 11 caracteres, `processing_status: "uploading"` e `publication_status: "draft"`
- `POST /videos` com `size_bytes: 10737418241`, ou com `content_type: "video/quicktime"`, retorna `400` com `error: "VALIDATION_ERROR"`
- `POST /videos/{publicId}/upload/parts` com 101 números retorna `400` com `error: "VALIDATION_ERROR"`
- `POST /videos/{publicId}/upload/complete` com todas as partes retorna `202` com `processing_status: "processing"`
- `DELETE /videos/{publicId}/upload` retorna `204`, e repetir a chamada retorna `404` com `error: "VIDEO_NOT_FOUND"`
- Qualquer rota com `{publicId}` de outro usuário retorna a mesma resposta `404` de um vídeo inexistente
- Qualquer rota sem token retorna `401`
- Um usuário que passa do limite de uma rota recebe `429`, enquanto outro usuário no mesmo IP continua atendido
- `POST /videos/{publicId}/upload/complete` com `parts: []` retorna `400` com `error: "VALIDATION_ERROR"`

---

### SI-03.9 — Criar Entrypoint do Worker

**Description:** Cria o segundo processo do `nestjs-project`, sem servidor HTTP, que reaproveita configuração, entidades e módulos da API.

**Technical actions:**

1. Extrair de `AppModule` para `src/core/core.module.ts` a configuração global e a conexão TypeORM, para os dois processos usarem a mesma definição (per `phase-01-configuracao-base/TD-04`)
2. Criar `src/worker.module.ts` — importa `CoreModule`, `StorageModule`, `QueueModule` no papel `worker` e as entidades `Video`, `Channel` e `User`, sem controllers nem guards (per `phase-03-videos/TD-04`)
3. Criar `src/worker.ts` com `NestFactory.createApplicationContext` e encerramento ordenado em `SIGTERM`, dando tempo para o job ativo terminar ou ser devolvido à fila
4. Adicionar os scripts `start:worker:dev` e `start:worker:prod`. O de desenvolvimento usa `node --watch` com `ts-node`, e não `nest start --watch`: os dois containers compartilham `dist/`, e `deleteOutDir` faria um watcher apagar a saída do outro
5. Atualizar `nestjs-project/CLAUDE.md` com os serviços `storage` e `video-worker`, a verificação de cada um e os novos comandos

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `WorkerModule` | Unit: compilação do módulo | `src/worker.module.spec.ts` |
| `CoreModule` | Unit: compilação do módulo | `src/core/core.module.spec.ts` |

**Dependencies:** SI-03.2 — container do worker; SI-03.3 — `StorageModule`; SI-03.4 — `QueueModule`; SI-03.5 — entidade `Video`

**Acceptance criteria:**

- `docker compose exec video-worker npm run start:worker:dev` sobe o worker sem abrir porta HTTP
- `GET /` na API continua retornando `200` com o worker parado
- Um job publicado com o worker parado fica na fila e é entregue quando ele volta
- Com API e worker em modo de desenvolvimento ao mesmo tempo, alterar um arquivo recarrega os dois sem derrubar nenhum

---

### SI-03.10 — Extrair Metadados e Thumbnail com FFmpeg

**Description:** Encapsula `ffprobe` e `ffmpeg` em serviços que leem o vídeo pela URL interna assinada, sem baixar o arquivo de até 10GB para o disco do worker.

**Technical actions:**

1. Criar `src/video-processing/ffmpeg-runner.ts` — executa os binários com `spawn` e lista de argumentos, sem shell, com `-protocol_whitelist` restrito a HTTP, e encerra o processo quando o `AbortSignal` dispara (per `phase-03-videos/TD-04`)
2. Criar `src/video-processing/media-probe.service.ts` — normaliza a saída do `ffprobe` em duração, dimensões de exibição, codecs e contêiner. Ignora capas embutidas ao escolher a faixa de vídeo
3. Distinguir no `MediaProbeService` os contêineres que o `ffprobe` agrupa: MP4 de MOV pelo `major_brand`, e WebM de Matroska pelo `DocType` no início do arquivo
4. Criar `src/video-processing/accepted-formats.ts` com a tabela de formatos aceitos do `Error Catalog` (per `phase-03-videos/TD-06`)
5. Criar `src/video-processing/thumbnail.service.ts` — extrai um quadro em 10% da duração, com teto de 10 segundos, em JPEG de até 1280 pixels de largura

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `accepted-formats` | Unit: combinações aceitas e recusadas | `src/video-processing/accepted-formats.spec.ts` |
| `MediaProbeService` | Integration: `ffprobe` real em vídeos curtos | `src/video-processing/media-probe.service.integration-spec.ts` |
| `ThumbnailService` | Integration: `ffmpeg` real | `src/video-processing/thumbnail.service.integration-spec.ts` |

Os vídeos de teste são gerados pelo próprio `ffmpeg` durante a execução, sem binários no repositório.

**Dependencies:** SI-03.2 — FFmpeg na imagem

**Acceptance criteria:**

- Um MP4 com H.264 e AAC resulta em duração, dimensões, codecs e contêiner `mp4` corretos
- Um WebM com VP9 e Opus resulta em contêiner `webm`; o mesmo conteúdo em Matroska é recusado
- Um MP4 com H.264 e sem áudio é aceito, com `audio_codec` nulo
- Um arquivo MOV, ou um MP4 com HEVC, é classificado como não aceito
- Um vídeo gravado na vertical tem altura maior que a largura
- Um vídeo de 1 segundo também gera thumbnail

---

### SI-03.11 — Processar Vídeos no Worker

**Description:** Consome a fila, grava metadados e thumbnail e leva o vídeo a `ready` ou `failed`, tolerando entrega repetida do mesmo job.

**Technical actions:**

1. Criar `src/video-processing/video-processing.service.ts` — ignora vídeo ausente ou fora de `processing`; caso contrário, analisa o arquivo, gera e grava a thumbnail e muda para `ready` com update condicional, junto com metadados e `content_type` detectado (per `phase-03-videos/TD-04`, `phase-03-videos/TD-05`)
2. Tratar formato não aceito como resultado final, e não como erro: mudar para `failed` com `UNSUPPORTED_FORMAT`, remover o arquivo original e concluir o job sem nova tentativa (per `phase-03-videos/TD-06`)
3. Criar `src/video-processing/video-processing.consumer.ts` — consome `video-processing`, um job por vez, repassa `job.signal` ao FFmpeg e deixa os demais erros subirem para o pg-boss repetir (per `phase-03-videos/TD-03`)
4. Consumir `video-processing-dlq` no mesmo consumer e marcar o vídeo como `failed` com `PROCESSING_ERROR`, mantendo o arquivo original
5. Criar `src/video-processing/video-processing.module.ts` e registrá-lo em `WorkerModule`

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `VideoProcessingService` | Unit: vídeo ausente, estado diferente, formato recusado | `src/video-processing/video-processing.service.spec.ts` |
| `VideoProcessingService` | Integration: banco, storage e FFmpeg reais | `src/video-processing/video-processing.service.integration-spec.ts` |
| `VideoProcessingConsumer` | Integration: consumo, repetição e DLQ | `src/video-processing/video-processing.consumer.integration-spec.ts` |
| `VideoProcessingModule` | Unit: compilação do módulo | `src/video-processing/video-processing.module.spec.ts` |

**Dependencies:** SI-03.7 — job publicado na conclusão; SI-03.9 — processo do worker; SI-03.10 — metadados e thumbnail

**Acceptance criteria:**

- Concluir o upload de um MP4 válido leva o vídeo a `ready`, com duração, metadados e thumbnail, sem nenhuma outra chamada
- Um arquivo de texto enviado como `video/mp4` leva o vídeo a `failed` com `UNSUPPORTED_FORMAT`, e o original sai do storage
- Com o storage fora do ar, o vídeo continua em `processing` durante as tentativas e fica `ready` se o storage voltar a tempo
- Esgotadas as tentativas, o vídeo fica `failed` com `PROCESSING_ERROR`, e o original continua no storage
- Entregar duas vezes o mesmo job não altera um vídeo que já está `ready`
- Encerrar o worker no meio de um processamento não perde o vídeo — o job é retomado depois

---

### SI-03.12 — Remover Uploads Expirados

**Description:** Cumpre o prazo de 24 horas de `phase-03-videos/TD-02`, removendo de hora em hora os rascunhos cujo upload não terminou.

**Technical actions:**

1. Criar `src/video-processing/upload-cleanup.service.ts` — em lotes, remove a linha com delete condicional (`uploading` e `upload_expires_at` vencido) e só então aborta o multipart e apaga um eventual objeto já montado. A condição no delete impede remover um upload concluído naquele instante
2. Registrar no log a falha ao limpar o storage de um vídeo e seguir com os demais; a regra de expiração do bucket (SI-03.3) remove depois o multipart que sobrar
3. Criar `src/video-processing/upload-cleanup.consumer.ts` — agenda `video-upload-cleanup` com `0 * * * *` na subida do worker e consome a fila (per `phase-03-videos/TD-03`)

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `UploadCleanupService` | Integration: banco e storage reais | `src/video-processing/upload-cleanup.service.integration-spec.ts` |
| `UploadCleanupConsumer` | Integration: agendamento único e consumo | `src/video-processing/upload-cleanup.consumer.integration-spec.ts` |

**Dependencies:** SI-03.6 — uploads com prazo; SI-03.9 — processo do worker

**Acceptance criteria:**

- Um rascunho em `uploading` com prazo vencido some do banco, e as suas partes somem do storage, na execução seguinte da limpeza
- Um rascunho dentro do prazo e um vídeo em `processing`, `ready` ou `failed` não são alterados
- Falha ao limpar o storage de um vídeo não impede a remoção dos outros
- Reiniciar o worker várias vezes mantém um único agendamento

---

### SI-03.13 — Implementar Consulta, Reprodução e Download

**Description:** Entrega ao dono o estado do vídeo e as URLs temporárias de thumbnail, reprodução e download.

**Technical actions:**

1. Adicionar ao `VideosService` a consulta de detalhes, com `thumbnail_url` assinada por 1 hora quando houver thumbnail
2. Adicionar a URL de reprodução, assinada por 6 horas com o `content_type` detectado, e lançar `VIDEO_NOT_READY` fora de `ready` (per `phase-03-videos/TD-06`)
3. Adicionar a URL de download, assinada por 1 hora com o nome original do arquivo, com a mesma checagem de estado (per `phase-03-videos/TD-06`)

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `VideosService` | Unit: estado do vídeo, validade das URLs, thumbnail ausente | `src/videos/videos.service.spec.ts` |
| `VideosService` | Integration: URLs lidas do storage real | `src/videos/videos.service.integration-spec.ts` |

**Dependencies:** SI-03.6 — `VideosService` e busca por dono

**Acceptance criteria:**

- A URL de reprodução de um vídeo `ready` atende uma requisição com `Range` no meio do arquivo com `206`
- A URL de reprodução responde com o `Content-Type` detectado no processamento
- A URL de download baixa o arquivo com o nome original
- Pedir reprodução ou download de um vídeo em `uploading`, `processing` ou `failed` resulta em `VIDEO_NOT_READY`

---

### SI-03.14 — Expor Endpoints de Consulta, Reprodução e Download

**Description:** Publica na API as rotas que o frontend usará para acompanhar o processamento, reproduzir e baixar o vídeo pela sua URL única.

**Route:** GET /videos/{publicId}, GET /videos/{publicId}/playback, GET /videos/{publicId}/download
**Test Specs:** see `docs/specs/videos.plan.md`
**Authorization:** Owner

**Technical actions:**

1. Criar os DTOs de resposta de detalhes e de URL temporária em `src/videos/dto/`, com `@ApiProperty` e campos anuláveis declarados
2. Criar `src/videos/videos.controller.ts` com as três rotas e a documentação `@nestjs/swagger` de cada resposta (per `openapi-docs-nestjs/TD-01`)
3. Aplicar os limites de `src/videos/videos-throttle.ts` às três rotas (per `phase-03-videos/TD-02`)
4. Regerar `openapi.json` com `npm run openapi:export` (per `openapi-docs-nestjs/TD-02`)

**Tests:** _(empty — controller only; behavior tests live in SI-03.13 and E2E in /plan-test-specs spec)_

**Dependencies:** SI-03.8 — limites de requisição dos vídeos; SI-03.13 — consulta e URLs

**Acceptance criteria:**

- `GET /videos/{publicId}` de um vídeo pronto retorna `200` com duração, metadados e `thumbnail_url`, sem `id`, `storage_key` nem `upload_id`
- `GET /videos/{publicId}` de um vídeo em processamento retorna `200` com `processing_status: "processing"` e os metadados nulos
- `GET /videos/{publicId}` de um vídeo recusado retorna `200` com `processing_status: "failed"` e `failure_reason: "UNSUPPORTED_FORMAT"`
- `GET /videos/{publicId}/playback` e `GET /videos/{publicId}/download` de um vídeo pronto retornam `200` com `url` e `expires_at`
- `GET /videos/{publicId}/playback` de um vídeo em processamento retorna `409` com `error: "VIDEO_NOT_READY"`
- As três rotas retornam `401` sem token e `404` com `error: "VIDEO_NOT_FOUND"` para quem não é o dono

---

## Technical Specifications

### Data Model

#### Video

Tabela `videos`. O dono do vídeo é o dono do canal (`channels.user_id`).

| Field | Type | Constraints |
|-------|------|-------------|
| id | uuid | PK, gerado na aplicação antes do insert (compõe `storage_key`); nunca exposto na API |
| public_id | varchar(11) | unique, not null — 11 caracteres base64url aleatórios (per `phase-03-videos/TD-07`) |
| channel_id | uuid | FK → `channels.id`, not null |
| processing_status | enum | not null, default `uploading`; valores `uploading`, `processing`, `ready`, `failed` (per `phase-03-videos/TD-05`) |
| publication_status | enum | not null, default `draft`; valores `draft`, `published`. Só `ready` pode virar `published`; a transição é da fase 04 (per `phase-03-videos/TD-05`) |
| failure_reason | enum | nullable; valores `UNSUPPORTED_FORMAT`, `PROCESSING_ERROR`. Preenchido só quando `processing_status = failed` |
| original_filename | varchar(255) | not null — usado no nome do arquivo de download |
| content_type | varchar(50) | not null — `video/mp4` ou `video/webm`; atualizado com o contêiner detectado no processamento |
| size_bytes | bigint | not null — com transformer para `number` (o driver devolve `bigint` como string) |
| storage_key | varchar(255) | unique, not null — `videos/{id}/original` |
| thumbnail_key | varchar(255) | nullable — `videos/{id}/thumbnail.jpg` |
| upload_id | varchar(255) | nullable, `select: false` — identificador do multipart; limpo na conclusão |
| part_size_bytes | integer | not null — tamanho de parte vigente quando o upload começou, para a retomada não depender da configuração atual |
| upload_expires_at | timestamp | not null — início do upload + 24 horas (per `phase-03-videos/TD-02`) |
| duration_seconds | double precision | nullable |
| width | integer | nullable — dimensão de exibição, já considerando a rotação |
| height | integer | nullable — dimensão de exibição, já considerando a rotação |
| video_codec | varchar(20) | nullable |
| audio_codec | varchar(20) | nullable — permanece `null` em vídeo pronto sem faixa de áudio |
| container | varchar(10) | nullable — `mp4` ou `webm` |
| created_at | timestamp | not null, `@CreateDateColumn` |
| updated_at | timestamp | not null, `@UpdateDateColumn` |

**Relations:** `Channel` has many `Video` (one-to-many); `Video` belongs to `Channel` via `channel_id`
**Indexes:** unique em `public_id`; unique em `storage_key`; `(channel_id)`; `(processing_status, upload_expires_at)` para a limpeza de uploads expirados

**Transições de `processing_status`:**

| De | Para | Quando |
|----|------|--------|
| — | `uploading` | `POST /videos` |
| `uploading` | `processing` | upload concluído, na mesma transação que enfileira o job |
| `uploading` | _(linha removida)_ | cancelamento pelo dono ou prazo de 24 horas vencido |
| `processing` | `ready` | metadados e thumbnail gravados |
| `processing` | `failed` | formato não aceito, ou tentativas de processamento esgotadas |

### API Contracts

Todos os endpoints exigem `Authorization: Bearer {access_token}`. Além dos erros listados, todos podem devolver `401` (token ausente ou inválido) e `429` (limite de requisições), no formato padrão do Nest já existente no projeto. `{publicId}` é o `public_id` do vídeo; o `id` interno nunca aparece.

#### POST /videos (SI-03.8)

Cria o rascunho e inicia o upload multipart.

**Request headers:**
- Content-Type: application/json

**Request body:**
- filename: string, required — 1 a 255 caracteres
- content_type: string, required — `video/mp4` ou `video/webm`
- size_bytes: integer, required — de 1 a 10737418240 (10GB)

**Response 201:**
- public_id: string (11 caracteres)
- processing_status: string — `uploading`
- publication_status: string — `draft`
- part_size_bytes: integer — tamanho de cada parte; a última pode ser menor
- part_count: integer
- upload_expires_at: string (ISO 8601)

**Error responses:**
- 400 validation error: quando o corpo é inválido, o tipo não é aceito ou o tamanho passa de 10GB

---

#### POST /videos/{publicId}/upload/parts (SI-03.8)

Assina um lote de URLs de partes. O navegador envia cada parte com `PUT` direto ao storage.

**Request headers:**
- Content-Type: application/json

**Request body:**
- part_numbers: integer[], required — 1 a 100 itens, sem repetição, cada um ≥ 1

**Response 200:**
- parts: array de `{ part_number: integer, url: string }`
- expires_at: string (ISO 8601) — validade das URLs

**Error responses:**
- 400 validation error: quando a lista é vazia, tem repetição ou passa de 100 itens
- 404 VIDEO_NOT_FOUND: quando o vídeo não existe ou é de outro usuário
- 409 UPLOAD_NOT_IN_PROGRESS: quando o vídeo não está em `uploading`
- 410 UPLOAD_EXPIRED: quando o prazo de 24 horas venceu
- 422 INVALID_UPLOAD_PARTS: quando algum número passa de `part_count`

---

#### GET /videos/{publicId}/upload/parts (SI-03.8)

Lista as partes já recebidas, para retomar o upload.

**Response 200:**
- parts: array de `{ part_number: integer, etag: string, size_bytes: integer }`
- part_size_bytes: integer
- part_count: integer
- upload_expires_at: string (ISO 8601)

**Error responses:**
- 404 VIDEO_NOT_FOUND: quando o vídeo não existe ou é de outro usuário
- 409 UPLOAD_NOT_IN_PROGRESS: quando o vídeo não está em `uploading`
- 410 UPLOAD_EXPIRED: quando o prazo de 24 horas venceu

---

#### POST /videos/{publicId}/upload/complete (SI-03.8)

Conclui o upload e enfileira o processamento.

**Request headers:**
- Content-Type: application/json

**Request body:**
- parts: array, required — 1 a 160 itens de `{ part_number: integer, etag: string }`. O máximo é o tamanho máximo do arquivo dividido pelo tamanho da parte, arredondado para cima (per `videos-edge-cases/TD-01`)

**Response 202:**
- public_id: string
- processing_status: string — `processing`

**Error responses:**
- 400 validation error: quando o corpo é inválido
- 404 VIDEO_NOT_FOUND: quando o vídeo não existe ou é de outro usuário
- 409 UPLOAD_NOT_IN_PROGRESS: quando o vídeo não está em `uploading`
- 410 UPLOAD_EXPIRED: quando o prazo de 24 horas venceu
- 422 INVALID_UPLOAD_PARTS: quando faltam partes, algum `etag` não confere ou a soma dos tamanhos difere de `size_bytes`. O upload continua aberto e pode ser corrigido

---

#### DELETE /videos/{publicId}/upload (SI-03.8)

Cancela o upload e remove o rascunho e as partes enviadas.

**Response 204:** No content.

**Error responses:**
- 404 VIDEO_NOT_FOUND: quando o vídeo não existe ou é de outro usuário
- 409 UPLOAD_NOT_IN_PROGRESS: quando o vídeo não está em `uploading`

---

#### GET /videos/{publicId} (SI-03.14)

Devolve o estado e os metadados do vídeo.

**Response 200:**
- public_id: string
- processing_status: string — `uploading`, `processing`, `ready` ou `failed`
- publication_status: string — `draft` ou `published`
- failure_reason: string | null — `UNSUPPORTED_FORMAT` ou `PROCESSING_ERROR`
- original_filename: string
- content_type: string
- size_bytes: integer
- duration_seconds: number | null
- width: integer | null
- height: integer | null
- video_codec: string | null
- audio_codec: string | null
- container: string | null
- thumbnail_url: string | null — URL assinada; `null` enquanto não houver thumbnail
- created_at: string (ISO 8601)

**Error responses:**
- 404 VIDEO_NOT_FOUND: quando o vídeo não existe ou é de outro usuário

---

#### GET /videos/{publicId}/playback (SI-03.14)

Devolve a URL temporária de reprodução. O storage atende `Range`, então o player busca só os trechos necessários.

**Response 200:**
- url: string
- expires_at: string (ISO 8601) — o player pede outra URL quando esta vencer

**Error responses:**
- 404 VIDEO_NOT_FOUND: quando o vídeo não existe ou é de outro usuário
- 409 VIDEO_NOT_READY: quando `processing_status` não é `ready`

---

#### GET /videos/{publicId}/download (SI-03.14)

Devolve a URL temporária de download, com `Content-Disposition: attachment` e o nome original do arquivo.

**Response 200:**
- url: string
- expires_at: string (ISO 8601)

**Error responses:**
- 404 VIDEO_NOT_FOUND: quando o vídeo não existe ou é de outro usuário
- 409 VIDEO_NOT_READY: quando `processing_status` não é `ready`

---

#### Limites de requisição — vídeos

Substituem o limite global de 10 por minuto só nestes endpoints (per `phase-03-videos/TD-02`). A contagem é por usuário autenticado, porque sob o strict BFF (`next-frontend-config-base/TD-03`) todas as requisições chegam com o IP do BFF.

| Endpoint | Limite por minuto |
|----------|-------------------|
| POST /videos | 10 |
| POST /videos/{publicId}/upload/parts | 60 |
| GET /videos/{publicId}/upload/parts | 60 |
| POST /videos/{publicId}/upload/complete | 20 |
| DELETE /videos/{publicId}/upload | 20 |
| GET /videos/{publicId} | 120 |
| GET /videos/{publicId}/playback | 60 |
| GET /videos/{publicId}/download | 60 |

#### Validade das URLs assinadas

| Uso | Validade | Motivo |
|-----|----------|--------|
| Envio de parte | 1 hora | cobre o envio de 64 MiB em conexão lenta; vencida, basta assinar de novo |
| Reprodução | 6 horas | cada avanço no vídeo é uma nova requisição, então a validade cobre a sessão (per `phase-03-videos/TD-06`) |
| Download e thumbnail | 1 hora | a validade é checada no início da requisição |

### Authorization Matrix

Na fase 03 todo vídeo é rascunho, então só o dono do canal tem acesso (per `phase-03-videos/TD-06`). Para os demais usuários a resposta é `404`, e não `403`, para não revelar que o rascunho existe.

| Endpoint | Anonymous | Authenticated | Owner |
|----------|-----------|---------------|-------|
| POST /videos | ✗ (401) | ✓ — cria no próprio canal | — |
| POST /videos/{publicId}/upload/parts | ✗ (401) | ✗ (404) | ✓ |
| GET /videos/{publicId}/upload/parts | ✗ (401) | ✗ (404) | ✓ |
| POST /videos/{publicId}/upload/complete | ✗ (401) | ✗ (404) | ✓ |
| DELETE /videos/{publicId}/upload | ✗ (401) | ✗ (404) | ✓ |
| GET /videos/{publicId} | ✗ (401) | ✗ (404) | ✓ |
| GET /videos/{publicId}/playback | ✗ (401) | ✗ (404) | ✓ |
| GET /videos/{publicId}/download | ✗ (401) | ✗ (404) | ✓ |

### Error Catalog

As respostas seguem o envelope herdado `{ statusCode, error, message }` (per `phase-02-auth/TD-07`). A coluna `errorCode` é o valor do campo `error`.

| errorCode | HTTP | Trigger |
|-----------|------|---------|
| VIDEO_NOT_FOUND | 404 | `publicId` inexistente ou de outro usuário |
| UPLOAD_NOT_IN_PROGRESS | 409 | Operação de upload em vídeo que não está em `uploading` |
| UPLOAD_EXPIRED | 410 | Assinar, listar ou concluir depois de `upload_expires_at`, antes de a limpeza remover o rascunho |
| INVALID_UPLOAD_PARTS | 422 | Número de parte fora do intervalo, parte ausente, `etag` divergente ou soma diferente de `size_bytes` |
| VIDEO_NOT_READY | 409 | Reprodução ou download com `processing_status` diferente de `ready` |

**Motivos de falha do processamento** — não são erros HTTP; aparecem em `failure_reason` no `GET /videos/{publicId}`:

| failure_reason | Quando | Arquivo original |
|----------------|--------|------------------|
| UNSUPPORTED_FORMAT | Contêiner ou codec fora da lista aceita, ou arquivo sem faixa de vídeo. Sem nova tentativa | removido do storage |
| PROCESSING_ERROR | Tentativas de processamento esgotadas | mantido, para permitir reprocessar |

**Formatos aceitos** (per `phase-03-videos/TD-06`), conferidos no conteúdo do arquivo e não só no `content_type` declarado:

| Contêiner | Vídeo | Áudio |
|-----------|-------|-------|
| MP4 | H.264 | AAC, ou sem áudio |
| WebM | VP8, VP9 ou AV1 | Opus ou Vorbis, ou sem áudio |

### Events/Messages

As filas ficam no PostgreSQL já existente, em schema próprio do pg-boss (per `phase-03-videos/TD-03`). A API só publica; consumo, manutenção e agendamento rodam apenas no worker (per `phase-03-videos/TD-04`).

#### video-processing

**Payload:**

```json
{ "video_id": "uuid" }
```

**Producer:** `VideoUploadsService` (per `phase-03-videos/TD-03`)
**Consumer:** `VideoProcessingConsumer`, no container `video-worker` (per `phase-03-videos/TD-04`)
**Trigger:** upload concluído. O job é gravado na mesma transação que muda o vídeo para `processing`, então nenhum dos dois existe sem o outro
**Delivery semantics:** at-least-once (per `phase-03-videos/TD-03`) — o consumidor é idempotente e ignora vídeo que não está mais em `processing`

| Opção da fila | Valor |
|---------------|-------|
| retryLimit | 3 |
| retryDelay | 30 segundos, com `retryBackoff` |
| expireInSeconds | 1800 |
| heartbeatSeconds | 60 |
| deadLetter | `video-processing-dlq` |

#### video-processing-dlq

**Payload:** o mesmo de `video-processing`

**Producer:** pg-boss, quando as tentativas se esgotam (per `phase-03-videos/TD-03`)
**Consumer:** `VideoProcessingConsumer` (per `phase-03-videos/TD-04`)
**Trigger:** quarta falha do mesmo job. O vídeo passa a `failed` com `failure_reason = PROCESSING_ERROR`
**Delivery semantics:** at-least-once (per `phase-03-videos/TD-03`)

#### video-upload-cleanup

**Payload:** vazio

**Producer:** agendamento do pg-boss, de hora em hora (per `phase-03-videos/TD-03`)
**Consumer:** `UploadCleanupConsumer`, no container `video-worker` (per `phase-03-videos/TD-04`)
**Trigger:** cron `0 * * * *`. Remove os rascunhos em `uploading` com `upload_expires_at` vencido e as partes enviadas (per `phase-03-videos/TD-02`)
**Delivery semantics:** at-least-once (per `phase-03-videos/TD-03`) — repetir a limpeza não tem efeito

---

## Dependency Map

```
SI-03.1 (root)
├── SI-03.3 — também depende de SI-03.2 (bibliotecas e storage configurado)
└── SI-03.4 — depende de SI-03.1 (pg-boss validado)

SI-03.2 (root, independente)
├── SI-03.3
└── SI-03.10 — depende de SI-03.2 (FFmpeg na imagem)

SI-03.5 (root, independente)

SI-03.3 + SI-03.5
└── SI-03.6 — início, retomada e cancelamento
    ├── SI-03.7 — também depende de SI-03.4 (enfileiramento transacional)
    │   └── SI-03.8 — endpoints de upload
    └── SI-03.13 — consulta, reprodução e download

SI-03.2 + SI-03.3 + SI-03.4 + SI-03.5
└── SI-03.9 — processo do worker

SI-03.7 + SI-03.9 + SI-03.10
└── SI-03.11 — processamento

SI-03.6 + SI-03.9
└── SI-03.12 — limpeza de uploads expirados

SI-03.8 + SI-03.13
└── SI-03.14 — endpoints de consulta, reprodução e download
```

Ordem linear de implementação: SI-03.1 → SI-03.2 → SI-03.3 → SI-03.4 → SI-03.5 → SI-03.6 → SI-03.7 → SI-03.8 → SI-03.9 → SI-03.10 → SI-03.11 → SI-03.12 → SI-03.13 → SI-03.14. SI-03.1 vem primeiro porque pode reabrir a escolha da fila.

---

## Deliverables

- [x] SI-03.1 — Validar pg-boss no Projeto CommonJS
- [x] SI-03.2 — Configurar Storage, Container do Worker e Variáveis de Ambiente
- [x] SI-03.3 — Criar StorageModule
- [x] SI-03.4 — Criar QueueModule com Enfileiramento Transacional
- [x] SI-03.5 — Criar Entidade Video e Migration
- [x] SI-03.6 — Implementar Início, Retomada e Cancelamento do Upload
- [x] SI-03.7 — Implementar Conclusão do Upload com Enfileiramento
- [x] SI-03.8 — Expor Endpoints de Upload
- [x] SI-03.9 — Criar Entrypoint do Worker
- [x] SI-03.10 — Extrair Metadados e Thumbnail com FFmpeg
- [x] SI-03.11 — Processar Vídeos no Worker
- [x] SI-03.12 — Remover Uploads Expirados
- [x] SI-03.13 — Implementar Consulta, Reprodução e Download
- [x] SI-03.14 — Expor Endpoints de Consulta, Reprodução e Download

**Full test suites** (a partir de `nestjs-project/`, com `db`, `mailpit` e `storage` em execução):

- [x] Backend tests pass (`docker compose exec nestjs-api npm test -- --runInBand`)
- [x] E2E tests pass (`docker compose exec nestjs-api npm run test:e2e -- --runInBand`)
- [x] Type/compilation checks pass (`docker compose exec nestjs-api npx tsc --noEmit`)
- [x] Lint passes (`docker compose exec nestjs-api npm run lint`)
- [x] Project builds successfully (`docker compose exec nestjs-api npm run build`)
