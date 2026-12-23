---
kind: task
name: task-videos-edge-cases
test_specs_aware: true
sources_mtime:
  docs/tasks/task-videos-edge-cases/context.md: "2026-12-23T17:32:18-03:00"
  docs/decisions/technical-decisions-videos-edge-cases.md: "2026-12-23T17:31:52-03:00"
  docs/decisions/technical-decisions-phase-03-videos.md: "2026-12-23T10:36:18-03:00"
  docs/decisions/technical-decisions-phase-02-auth.md: "2026-12-23T10:36:18-03:00"
  docs/phases/phase-03-videos/context.md: "2026-12-23T10:36:18-03:00"
  .claude/skills/testing-guide-nestjs-project/SKILL.md: "2026-12-17T20:56:54-03:00"
---

# Task — Casos de borda no upload, no download e no processamento de vídeos

## Objective

> Comportamento da aplicação:
> - A conclusão do upload aceita até 10.000 partes no contrato, mas o limite de 100 kB do corpo da requisição barra antes disso.
> - A listagem de partes deve retornar 500 se o upload já foi montado no storage e o vídeo continua como uploading.
> - Partes intermediárias menores que 5 MiB provavelmente também resultam em 500.
> - O download usa o tipo de arquivo declarado no upload, não o detectado no processamento.
> - Uma falha no processamento depois de a thumbnail ser salva deixa esse arquivo sobrando no storage.

---

## Step Implementations

### SI-1 — Exigir o tamanho combinado de cada parte na conclusão

**Description:** Recusa com 422, antes de chamar o storage, a conclusão em que uma parte intermediária não tem o tamanho definido no início do upload. Cobre as partes menores que 5 MiB, que hoje só falham dentro do storage.

**Technical actions:**

1. Em `nestjs-project/src/videos/video-uploads.service.ts`, fazer `matchesStoredParts` receber também `part_size_bytes` do vídeo e exigir que toda parte armazenada, exceto a de maior `partNumber`, tenha exatamente esse tamanho (resolução de AMB-2, `validation.md`). As conferências atuais de quantidade, `etag` e soma continuam (per `phase-03-videos/TD-02`)
2. Repassar `part_size_bytes` em `assembleObject`, usando o valor gravado no vídeo, e não a constante, para que um upload iniciado antes de uma mudança de tamanho continue válido
3. Em `src/videos/video-uploads-complete.service.spec.ts`, ajustar o vídeo dos cenários existentes para `part_size_bytes: 60`. As partes do teste têm 60 e 40 bytes, e a fixture usa 40, combinação que a nova regra recusa

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `VideoUploadsService` | Unit: parte intermediária menor, parte intermediária maior e última parte menor, com soma correta nos três casos | `src/videos/video-uploads-complete.service.spec.ts` |
| `VideoUploadsService` | Integration: banco e storage reais — parte 1 menor que 5 MiB com soma correta, seguida do reenvio das partes certas | `src/videos/video-uploads-complete.service.integration-spec.ts` |

**Dependencies:** none

**Acceptance criteria:**

- `POST /videos/{publicId}/upload/complete` com uma parte intermediária menor que `part_size_bytes` retorna `422` com `error: "INVALID_UPLOAD_PARTS"`, mesmo que a soma dos tamanhos seja igual a `size_bytes`
- A mesma chamada com uma parte intermediária maior que `part_size_bytes` também retorna `422` com `error: "INVALID_UPLOAD_PARTS"`
- Depois desse `422`, o vídeo continua em `uploading`, e reenviar as partes com o tamanho certo permite concluir com `202`
- Um upload em que só a última parte é menor que `part_size_bytes` continua sendo concluído com `202`

---

### SI-2 — Reconhecer o arquivo já montado na consulta de partes

**Description:** Faz o serviço de upload distinguir "upload aberto" de "arquivo já montado" ao listar partes, em vez de deixar o erro do storage virar 500.

**Technical actions:**

1. Em `nestjs-project/src/videos/video-uploads.service.ts`, extrair de `assembleObject` a conferência do arquivo montado (`getObjectSize(storage_key)` igual a `size_bytes`; caso contrário, `UploadNotInProgressException`) para um método privado usado pelos dois fluxos
2. Acrescentar `fileAssembled: boolean` à interface `UploadProgress`
3. Em `listParts`, tratar `UploadNotFoundError`: com o arquivo montado, devolver `parts: []` e `fileAssembled: true`; sem ele, deixar subir `UploadNotInProgressException` (resolução de AMB-1, `validation.md`). No caminho normal, `fileAssembled` é `false`. Os demais erros do storage continuam subindo

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `VideoUploadsService` | Unit: upload aberto, arquivo montado, arquivo ausente, tamanho diferente e outra falha do storage | `src/videos/video-uploads.service.spec.ts` |
| `VideoUploadsService` | Integration: banco e storage reais — listar depois de uma conclusão que falhou ao enfileirar, e concluir de novo | `src/videos/video-uploads-complete.service.integration-spec.ts` |

**Dependencies:** SI-1 — as duas mudanças alteram `assembleObject`

**Acceptance criteria:**

- Uma conclusão que monta o arquivo e falha ao gravar no banco deixa o vídeo em `uploading`; consultar as partes nesse estado indica arquivo montado, com a lista vazia
- Repetir a conclusão nesse estado leva o vídeo a `processing`, com um único job na fila
- Consultar as partes quando o upload não existe mais no storage e o arquivo está ausente ou tem outro tamanho resulta em `UPLOAD_NOT_IN_PROGRESS`, e não em erro interno
- Consultar as partes de um upload aberto continua devolvendo as partes recebidas, sem indicar arquivo montado

---

### SI-3 — Atualizar o contrato dos endpoints de upload

**Description:** Publica na API o novo limite de partes da conclusão e o campo `file_assembled` da listagem, com a documentação OpenAPI correspondente.

**Route:** GET /videos/{publicId}/upload/parts, POST /videos/{publicId}/upload/complete
**Test Specs:** see `docs/specs/video-uploads-edge-cases.plan.md`
**Authorization:** Owner

**Technical actions:**

1. Em `nestjs-project/src/videos/video-upload.constants.ts`, trocar o valor fixo de `MAX_COMPLETED_PARTS` por `Math.ceil(MAX_UPLOAD_SIZE_BYTES / UPLOAD_PART_SIZE_BYTES)` (per `videos-edge-cases/TD-01`). `CompleteUploadDto` já usa a constante em `@ArrayMaxSize` (per `phase-02-auth/TD-06`), e o limite do corpo da requisição não muda
2. Acrescentar `file_assembled: boolean` a `UploadProgressResponseDto`, com `@ApiProperty` e descrição do significado, e preenchê-lo em `VideoUploadsController.listParts`
3. Em `VideoUploadsController`, atualizar as descrições de `listParts` (arquivo já montado) e do `422` de `complete` (tamanho das partes)
4. Regerar `openapi.json` com `npm run openapi:export` e conferir que o diff traz só o campo e as descrições. As propriedades ausentes nos DTOs de requisição são outra tarefa e não entram aqui

**Tests:** _(empty — controller and DTO only; service tests live in SI-1 and SI-2, E2E in /plan-test-specs spec)_

**Dependencies:** SI-1 — regra descrita no `422`; SI-2 — indicação de arquivo montado

**Acceptance criteria:**

- `POST /videos/{publicId}/upload/complete` com 161 partes retorna `400` com `error: "VALIDATION_ERROR"`, e o vídeo continua em `uploading`
- `POST /videos/{publicId}/upload/complete` com 160 partes que não foram enviadas passa pela validação do corpo e retorna `422` com `error: "INVALID_UPLOAD_PARTS"`
- `GET /videos/{publicId}/upload/parts` de um upload aberto retorna `200` com `file_assembled: false`
- `GET /videos/{publicId}/upload/parts` com o arquivo já montado no storage retorna `200` com `parts: []` e `file_assembled: true`, e `POST /videos/{publicId}/upload/complete` em seguida retorna `202`
- `GET /videos/{publicId}/upload/parts` sem o upload e sem o arquivo no storage retorna `409` com `error: "UPLOAD_NOT_IN_PROGRESS"`
- `openapi.json` declara `file_assembled` como booleano obrigatório na resposta da listagem

---

### SI-4 — Baixar o vídeo com o tipo detectado no processamento

**Description:** Faz o download informar o tipo real do arquivo, como a reprodução já faz, em vez do tipo declarado no upload e guardado no storage.

**Technical actions:**

1. Em `nestjs-project/src/videos/videos.service.ts`, passar `contentType: video.content_type` a `signGetUrl` em `getDownloadUrl`, junto com `downloadFilename`. `StorageService.signGetUrl` já aceita os dois (per `phase-03-videos/TD-06`)

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `VideosService` | Unit: opções passadas à assinatura do download | `src/videos/videos.service.spec.ts` |
| `VideosService` | Integration: resposta real do storage para um arquivo guardado como `video/mp4` e detectado como `video/webm` | `src/videos/videos.service.integration-spec.ts` |

A resposta HTTP da rota não muda, então o E2E existente continua valendo sem alteração.

**Dependencies:** none

**Acceptance criteria:**

- Baixar pela URL de `GET /videos/{publicId}/download` um arquivo enviado como `video/mp4` e detectado como WebM traz `Content-Type: video/webm`
- O mesmo download mantém `Content-Disposition: attachment` com o nome original do arquivo

---

### SI-5 — Remover a thumbnail quando o processamento falha de vez

**Description:** Apaga do storage a thumbnail deixada por uma tentativa que falhou depois de salvá-la, sem atrasar a mudança do vídeo para `failed` e sem tocar na de um vídeo pronto.

**Technical actions:**

1. Em `nestjs-project/src/video-processing/video-processing.service.ts`, fazer `markAsFailed` gravar o status com o update condicional atual e, depois, remover `thumbnailKeyFor(videoId)` se o vídeo estiver em `failed`. A condição é o estado do vídeo, e não o número de linhas alteradas, para que a repetição do job ainda remova o arquivo (per `phase-03-videos/TD-05`)
2. Não envolver as duas operações em uma transação como em `reject()`: a falha da remoção sobe para o pg-boss repetir o job, mas o status já fica gravado. Registrar o motivo no comentário do método
3. Em `src/queue/queue.constants.ts`, definir `retryLimit: 5`, `retryDelay: 30` e `retryBackoff: true` para `video-processing-dlq` (per `phase-03-videos/TD-03`). `QueueModule` já reaplica as opções a uma fila existente quando o worker inicia
4. Em `src/video-processing/video-processing.consumer.ts`, registrar no log a falha do job de `video-processing-dlq` antes de relançá-la, como já ocorre em `video-processing`
5. Em `src/video-processing/video-processing.consumer.integration-spec.ts`, zerar também o `retryDelay` de `video-processing-dlq` em `startWorker`, para o teste não esperar 30 segundos

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `VideoProcessingService` | Unit: remove em `failed`, não remove em `ready`, em `processing` ou com vídeo ausente, e propaga a falha da remoção | `src/video-processing/video-processing.service.spec.ts` |
| `VideoProcessingService` | Integration: banco e storage reais — thumbnail existente, thumbnail inexistente e vídeo `ready` | `src/video-processing/video-processing.service.integration-spec.ts` |
| `VideoProcessingConsumer` | Integration: falha ao gravar `ready` em todas as tentativas, e remoção que falha na primeira vez | `src/video-processing/video-processing.consumer.integration-spec.ts` |
| `QUEUE_DEFINITIONS` | Integration: opções de `video-processing-dlq` no pg-boss real | `src/queue/queue.service.integration-spec.ts` |

**Dependencies:** none

**Acceptance criteria:**

- Um vídeo cujas tentativas se esgotam depois de a thumbnail ser salva fica `failed` com `PROCESSING_ERROR`, sem thumbnail no storage e com o arquivo original mantido
- Um vídeo que falha antes de gerar a thumbnail fica `failed` com `PROCESSING_ERROR`, sem erro na remoção
- Com o storage fora do ar na hora da remoção, o vídeo já aparece como `failed`, e a thumbnail é removida em uma nova tentativa quando o storage volta
- Entregar o job de falha de um vídeo `ready` não altera o vídeo nem a sua thumbnail

---

## Technical Specifications

### API Contracts

Só aparecem aqui os três endpoints cujo comportamento muda. Rotas, autenticação, regra de dono e limites de requisição continuam como na fase 03, assim como o `401` e o `429` comuns a todos eles. `{publicId}` é o `public_id` do vídeo.

#### GET /videos/{publicId}/upload/parts (SI-3)

Lista as partes já recebidas, para retomar o upload. Passa a responder também quando o arquivo já foi montado no storage, mas o vídeo continua em `uploading`. Isso ocorre quando uma conclusão anterior falhou ao gravar no banco.

**Response 200:**
- parts: array de `{ part_number: integer, etag: string, size_bytes: integer }` — vazio quando `file_assembled` é `true`
- part_size_bytes: integer
- part_count: integer
- upload_expires_at: string (ISO 8601)
- file_assembled: boolean — **campo novo**, sempre presente. `true` indica que o arquivo já está montado no storage: não há parte a enviar, basta repetir a conclusão

**Error responses:**
- 404 VIDEO_NOT_FOUND: quando o vídeo não existe ou é de outro usuário
- 409 UPLOAD_NOT_IN_PROGRESS: quando o vídeo não está em `uploading`, ou quando o upload não existe mais no storage e o arquivo montado está ausente ou tem tamanho diferente de `size_bytes`
- 410 UPLOAD_EXPIRED: quando o prazo de 24 horas venceu, mesmo com o arquivo montado

---

#### POST /videos/{publicId}/upload/complete (SI-3)

Conclui o upload e enfileira o processamento.

**Request headers:**
- Content-Type: application/json

**Request body:**
- parts: array, required — de 1 até o número máximo de partes de um arquivo, de `{ part_number: integer, etag: string }`. O máximo é o tamanho máximo do arquivo dividido pelo tamanho da parte, arredondado para cima: 160 hoje (per `videos-edge-cases/TD-01`)

**Response 202:**
- public_id: string
- processing_status: string — `processing`

**Error responses:**
- 400 validation error: quando o corpo é inválido, inclusive com mais partes que o máximo
- 404 VIDEO_NOT_FOUND: quando o vídeo não existe ou é de outro usuário
- 409 UPLOAD_NOT_IN_PROGRESS: quando o vídeo não está em `uploading`
- 410 UPLOAD_EXPIRED: quando o prazo de 24 horas venceu
- 422 INVALID_UPLOAD_PARTS: quando faltam partes, algum `etag` não confere, a soma dos tamanhos difere de `size_bytes` ou **alguma parte, exceto a última, não tem exatamente `part_size_bytes`**. O upload continua aberto e pode ser corrigido com o reenvio da parte

Quando o arquivo já está montado (`file_assembled: true` na listagem), a conclusão não confere a lista com o storage, porque as partes não existem mais lá. A lista só precisa passar na validação do corpo. Esse comportamento já existe e não muda.

---

#### GET /videos/{publicId}/download (SI-4)

Devolve a URL temporária de download. O corpo da resposta não muda; muda o que o storage responde a quem usa a URL.

**Response 200:**
- url: string — a resposta do storage traz `Content-Type` igual ao `content_type` do vídeo, que o processamento grava a partir do conteúdo do arquivo, e mantém `Content-Disposition: attachment` com o nome original
- expires_at: string (ISO 8601)

**Error responses:**
- 404 VIDEO_NOT_FOUND: quando o vídeo não existe ou é de outro usuário
- 409 VIDEO_NOT_READY: quando `processing_status` não é `ready`

---

#### Validation Rules — conclusão do upload

| Regra | Onde é conferida | Resposta |
|-------|------------------|----------|
| `parts` tem de 1 a 160 itens; o máximo é derivado das constantes de tamanho, não escrito como número | validação do corpo | 400 |
| Toda parte, exceto a de maior `part_number`, tem exatamente `part_size_bytes` do vídeo, mesmo que o storage aceite outro tamanho | partes listadas pelo storage | 422 `INVALID_UPLOAD_PARTS` |
| A última parte tem o tamanho que completa `size_bytes` | soma das partes listadas pelo storage | 422 `INVALID_UPLOAD_PARTS` |

O limite global de 100 kB do corpo não muda (per `videos-edge-cases/TD-01`). Uma lista grande o bastante para passar dele continua barrada antes da validação.

### Error Catalog

Nenhum código novo. As respostas seguem o envelope `{ statusCode, error, message }` (per `phase-02-auth/TD-07`); a coluna `errorCode` é o valor do campo `error`. Só mudam os gatilhos abaixo:

| errorCode | HTTP | Trigger |
|-----------|------|---------|
| VALIDATION_ERROR | 400 | Conclusão com mais partes que o máximo de um arquivo (per `videos-edge-cases/TD-01`) |
| UPLOAD_NOT_IN_PROGRESS | 409 | Também na listagem de partes, quando o upload não existe mais no storage e o arquivo montado está ausente ou tem outro tamanho. Antes resultava em 500 |
| INVALID_UPLOAD_PARTS | 422 | Também quando uma parte que não é a última tem tamanho diferente de `part_size_bytes` |

### Events/Messages

#### video-processing-dlq

**Payload:**

```json
{ "video_id": "uuid" }
```

**Producer:** pg-boss, quando as tentativas de `video-processing` se esgotam (per `phase-03-videos/TD-03`)
**Consumer:** `VideoProcessingConsumer`, no container `video-worker` (per `phase-03-videos/TD-04`)
**Trigger:** quarta falha do mesmo job. O vídeo passa a `failed` com `PROCESSING_ERROR` e, em seguida, a thumbnail é removida do storage. O arquivo original é mantido
**Delivery semantics:** at-least-once (per `phase-03-videos/TD-03`) — repetir o job remove a thumbnail de novo, sem efeito se ela já não existe

| Opção da fila | Hoje | Depois |
|---------------|------|--------|
| retryLimit | 2 (padrão do pg-boss) | 5 |
| retryDelay | 0 (padrão do pg-boss) | 30 segundos, com `retryBackoff` |

**Ordem das operações:** o status é gravado antes e não depende da remoção. O storage fora do ar é uma causa provável do esgotamento das tentativas; se a remoção desfizesse o status, como na recusa de formato, o vídeo ficaria preso em `processing`. Se a remoção falha, o job é repetido e só a remoção está pendente.

**Vídeo que não falhou:** se o vídeo não está em `failed`, o job não altera o status e não remove nada. A thumbnail de um vídeo `ready` nunca é apagada.

---

## Dependency Map

```
SI-1 (root)
└── SI-2 — depende de SI-1 (as duas alteram assembleObject)
    └── SI-3 — depende de SI-1 e SI-2 (o contrato expõe as duas mudanças)

SI-4 (root, independente)

SI-5 (root, independente)
```

Ordem linear de implementação: SI-1 → SI-2 → SI-3 → SI-4 → SI-5.

---

## Deliverables

- [ ] SI-1 — Exigir o tamanho combinado de cada parte na conclusão
- [ ] SI-2 — Reconhecer o arquivo já montado na consulta de partes
- [ ] SI-3 — Atualizar o contrato dos endpoints de upload
- [ ] SI-4 — Baixar o vídeo com o tipo detectado no processamento
- [ ] SI-5 — Remover a thumbnail quando o processamento falha de vez

**Full test suites** (a partir de `nestjs-project/`, com `db`, `mailpit` e `storage` em execução):

- [ ] Backend tests pass (`docker compose exec nestjs-api npm test -- --runInBand`)
- [ ] E2E tests pass (`docker compose exec nestjs-api npm run test:e2e -- --runInBand`)
- [ ] Type/compilation checks pass (`docker compose exec nestjs-api npx tsc --noEmit`)
- [ ] Lint passes (`docker compose exec nestjs-api npm run lint`)
- [ ] Project builds successfully (`docker compose exec nestjs-api npm run build`)
