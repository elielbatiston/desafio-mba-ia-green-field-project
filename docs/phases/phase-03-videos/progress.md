# phase-03-videos — Progress

**Status:** completed
**SIs:** 14/14 completed

### SI-03.1 — Validar pg-boss no Projeto CommonJS
- **Status:** completed
- **Tests:** 1/1 passing (src/queue/pg-boss.integration-spec.ts)
- **Observations:** require(esm) no Jest exigiu jest 30.5.2 e `--experimental-vm-modules` nos scripts `test*`; `npx jest` sem a flag não carrega o pg-boss. Pré-existentes, fora do escopo: `migrations.integration-spec.ts` falha quando sobra o tipo `verification_tokens_type_enum` no banco (o spec remove tabelas, não tipos; SI-03.5 edita esse arquivo); `npm test` não encerra após o fim das suítes (handle aberto).

### SI-03.2 — Configurar Storage, Container do Worker e Variáveis de Ambiente
- **Status:** completed
- **Tests:** 10/10 passing (env.validation.integration-spec.ts, storage.config.spec.ts); E2E 52/52
- **Observations:** `docker compose` agora exige `STORAGE_ACCESS_KEY_ID` e `STORAGE_SECRET_ACCESS_KEY` no `.env`. Pré-existente: `MAIL_FROM` no `.env.example` sem aspas simples quebra o `docker compose` de quem copiar o arquivo.

### SI-03.3 — Criar StorageModule
- **Status:** completed
- **Tests:** 16/16 passing (storage.service.integration-spec.ts, setup-storage.integration-spec.ts, storage.module.spec.ts); suíte completa 166/167 (só a falha pré-existente de migrations); E2E 52/52
- **Observations:** `npm run storage:setup` precisa rodar uma vez em cada volume novo de storage; documentar no `nestjs-project/CLAUDE.md` (SI-03.8). `nestjs-api` não declara `depends_on` de `storage` no `compose.yaml`; quando o `StorageModule` entrar no `AppModule`, avaliar.

### SI-03.4 — Criar QueueModule com Enfileiramento Transacional
- **Status:** completed
- **Tests:** 14/14 passing em src/queue (typeorm-boss-db.integration-spec.ts, queue.service.integration-spec.ts, queue.module.spec.ts, pg-boss.integration-spec.ts); suíte completa 179/180 (só a falha pré-existente de migrations); E2E 52/52
- **Observations:** `QueueModule` ainda não está no `AppModule`. `stop()` roda em `beforeApplicationShutdown`; o processo só o dispara em SIGTERM se os shutdown hooks estiverem habilitados (worker: SI-03.9; a API não chama `enableShutdownHooks` hoje). Além do plano: `QueueModule.register()` é global (chamar só no `AppModule` e no `WorkerModule`), o worker reaplica as opções das filas na subida (`updateQueue`), o pool da API é limitado a 2 conexões e há o helper `src/test/create-queue-testing-module.ts`.

### SI-03.5 — Criar Entidade Video e Migration
- **Status:** completed
- **Tests:** 10/10 passing (video.entity.integration-spec.ts, videos.module.spec.ts, migrations.integration-spec.ts); suíte completa 188/188; E2E 52/52
- **Observations:** a falha pré-existente de migrations foi resolvida (o spec agora remove também os tipos enum). Pré-existente, fora do escopo: `npm run lint` não passa (188 problemas em arquivos anteriores a esta SI; nenhum novo).

### SI-03.6 — Implementar Início, Retomada e Cancelamento do Upload
- **Status:** completed
- **Tests:** 22/22 passing nos 4 specs da SI; suíte completa 212/212; E2E 52/52
- **Observations:** além do plano: `ChannelsService.findByUserId`; o cancelamento usa `StorageService.discardUpload`, que apaga o objeto quando o multipart já não existe (reusar na SI-03.12). `listParts` ainda devolve erro 500 se o multipart sumiu com o vídeo em `uploading` (falha parcial da conclusão, SI-03.7).

### SI-03.7 — Implementar Conclusão do Upload com Enfileiramento
- **Status:** completed
- **Tests:** 19/19 passing nos 2 specs da SI; suíte completa 231/231; E2E 52/52
- **Observations:** além do plano: `QueueModule.register('producer')` no `AppModule`; se o multipart sumiu e o objeto não tem o tamanho esperado, a conclusão responde `UPLOAD_NOT_IN_PROGRESS`. `listParts` continua devolvendo 500 quando o multipart já foi fechado com o vídeo em `uploading`. Não tratado: partes não finais menores que 5 MiB cuja soma bate com o arquivo passam na comparação e o erro do storage sairia como 500 (não verificado no SeaweedFS).

### SI-03.8 — Expor Endpoints de Upload
- **Status:** completed
- **Tests:** 2/2 unitários e 10/10 E2E da SI; suíte completa 233/233; E2E 62/62
- **Observations:**
  - `storage:setup` documentado no `nestjs-project/CLAUDE.md`.
  - No `openapi.json`, os DTOs de entrada saem sem propriedades (`InitiateUploadDto`, `SignUploadPartsDto`, `CompleteUploadDto`), como já ocorre com os de auth: `openapi:export` roda com `ts-node`, sem o plugin do Swagger. Corrigir antes de o frontend consumir o contrato.
  - O contrato aceita até 10000 partes na conclusão, mas o limite padrão de 100 kB do corpo JSON responderia 413 perto disso; um arquivo de 10GB usa no máximo 160 partes.

### SI-03.9 — Criar Entrypoint do Worker
- **Status:** completed
- **Tests:** 2/2 passing (core.module.spec.ts, worker.module.spec.ts); suíte completa 235/235; E2E 62/62
- **Observations:**
  - Verificado nos containers: worker sobe sem porta HTTP; alteração em arquivo reinicia API e worker; API responde 200 com o worker parado.
  - A entrega de um job publicado com o worker parado só pode ser verificada na SI-03.11, quando houver consumidor.
  - No container de desenvolvimento o PID 1 é `tail -f /dev/null`, então `docker compose stop` não envia SIGTERM ao worker iniciado por `exec`. Em produção, com o worker como processo principal, o `stop_grace_period` precisa passar dos 30s que o pg-boss espera pelo job ativo.

### SI-03.10 — Extrair Metadados e Thumbnail com FFmpeg
- **Status:** completed
- **Tests:** 33/33 passing em src/video-processing; suíte completa 268/268; E2E 62/62
- **Observations:**
  - Os serviços ainda não estão em nenhum módulo; a SI-03.11 os registra no worker.
  - Para a SI-03.11: `UnreadableMediaError` (arquivo que não é mídia) equivale a `UNSUPPORTED_FORMAT`; os demais erros permitem nova tentativa. `container` de formato recusado pode passar de 10 caracteres, então só gravar formatos aceitos.
  - `durationSeconds` pode ser nulo (WebM gravado pelo navegador costuma não trazer duração).
  - O `-protocol_whitelist` inclui `https` e `tls` além de `http`, para um storage com TLS.

### SI-03.11 — Processar Vídeos no Worker
- **Status:** completed
- **Tests:** 19/19 passing nos 4 arquivos da SI; suíte completa 287/287; E2E 62/62
- **Observations:**
  - A recusa por formato grava `failed` e remove o original dentro da mesma transação: se a remoção falhar, o vídeo continua em `processing` e o job é repetido.
  - Cada parada do worker que estoura os 30s de espera consome uma das 4 tentativas do job.
  - Se o worker morrer sem encerrar (queda, OOM), o job só volta depois que o heartbeat vencer; esse caminho é do pg-boss e não tem teste aqui.
  - Arquivos gerados para um vídeo que acabe em `failed` com `PROCESSING_ERROR` depois de a thumbnail ter sido gravada ficam no storage.

### SI-03.12 — Remover Uploads Expirados
- **Status:** completed
- **Tests:** 8/8 passing nos 2 arquivos da SI; suíte completa 295/295; E2E 62/62
- **Observations:**
  - Se a limpeza do storage falhar, a linha já foi removida e a falha fica só no log. A regra de expiração do bucket remove o multipart que sobrar, mas não um objeto já montado.
  - O agendamento usa UTC, e uma execução perdida com o worker parado não é reposta; a seguinte remove o que ficou.

### SI-03.13 — Implementar Consulta, Reprodução e Download
- **Status:** completed
- **Tests:** 19/19 passing nos 2 arquivos da SI; suíte completa 310/310; E2E 62/62
- **Observations:** none

### SI-03.14 — Expor Endpoints de Consulta, Reprodução e Download
- **Status:** completed
- **Tests:** 8/8 passing em `test/videos.e2e-spec.ts`; suíte completa 310/310; E2E 70/70
- **Observations:** none

## Verificação final

- **Testes:** 310/310 (52 suítes); E2E 70/70 (5 suítes), ambos com `--forceExit`
- **Type-check e build:** passaram
- **Lint:** resolvido depois da fase, na task [`nestjs-tests-lint`](../../tasks/task-nestjs-tests-lint/progress.md) (per `nestjs-tests-lint/TD-01`). No encerramento da fase, a falha foi aceita como pendência anterior a ela: 138 erros e 40 avisos em 9 arquivos de teste; a fase 03 não introduziu nenhum (rodado sem `--fix`).
