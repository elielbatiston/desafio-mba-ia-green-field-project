# phase-03-videos — Progress

**Status:** in_progress
**SIs:** 1/14 completed

### SI-03.1 — Validar pg-boss no Projeto CommonJS
- **Status:** completed
- **Tests:** 1/1 passing (src/queue/pg-boss.integration-spec.ts)
- **Observations:** require(esm) no Jest exigiu jest 30.5.2 e `--experimental-vm-modules` nos scripts `test*`; `npx jest` sem a flag não carrega o pg-boss. Pré-existentes, fora do escopo: `migrations.integration-spec.ts` falha quando sobra o tipo `verification_tokens_type_enum` no banco (o spec remove tabelas, não tipos; SI-03.5 edita esse arquivo); `npm test` não encerra após o fim das suítes (handle aberto).

### SI-03.2 — Configurar Storage, Container do Worker e Variáveis de Ambiente
- **Status:** pending
- **Tests:** —
- **Observations:** none

### SI-03.3 — Criar StorageModule
- **Status:** pending
- **Tests:** —
- **Observations:** none

### SI-03.4 — Criar QueueModule com Enfileiramento Transacional
- **Status:** pending
- **Tests:** —
- **Observations:** none

### SI-03.5 — Criar Entidade Video e Migration
- **Status:** pending
- **Tests:** —
- **Observations:** none

### SI-03.6 — Implementar Início, Retomada e Cancelamento do Upload
- **Status:** pending
- **Tests:** —
- **Observations:** none

### SI-03.7 — Implementar Conclusão do Upload com Enfileiramento
- **Status:** pending
- **Tests:** —
- **Observations:** none

### SI-03.8 — Expor Endpoints de Upload
- **Status:** pending
- **Tests:** —
- **Observations:** none

### SI-03.9 — Criar Entrypoint do Worker
- **Status:** pending
- **Tests:** —
- **Observations:** none

### SI-03.10 — Extrair Metadados e Thumbnail com FFmpeg
- **Status:** pending
- **Tests:** —
- **Observations:** none

### SI-03.11 — Processar Vídeos no Worker
- **Status:** pending
- **Tests:** —
- **Observations:** none

### SI-03.12 — Remover Uploads Expirados
- **Status:** pending
- **Tests:** —
- **Observations:** none

### SI-03.13 — Implementar Consulta, Reprodução e Download
- **Status:** pending
- **Tests:** —
- **Observations:** none

### SI-03.14 — Expor Endpoints de Consulta, Reprodução e Download
- **Status:** pending
- **Tests:** —
- **Observations:** none
