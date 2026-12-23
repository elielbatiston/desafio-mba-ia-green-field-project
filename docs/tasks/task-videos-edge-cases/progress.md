# task-videos-edge-cases — Progress

**Status:** in_progress
**SIs:** 5/5 completed

### SI-1 — Exigir o tamanho combinado de cada parte na conclusão
- **Status:** completed
- **Tests:** 22 passing
- **Observations:**
  - O erro 500 foi confirmado no SeaweedFS antes da correção: ao montar um arquivo com uma parte intermediária menor que 5 MiB, ele responde "Your proposed upload is smaller than the minimum allowed object size".
  - Após revisão (/simplify), `matchesStoredParts` recebe o vídeo em vez de dois números. O caso unitário "última parte menor" ficou só no primeiro teste do arquivo, que já usa partes de 60 e 40 bytes.

### SI-2 — Reconhecer o arquivo já montado na consulta de partes
- **Status:** completed
- **Tests:** 23 passing
- **Observations:**
  - `fileAssembled` existe só no serviço; o endpoint passa a expor `file_assembled` na SI-3.
  - Além dos casos do plano, o teste de integração cobre o upload abortado no storage sem arquivo montado (`UPLOAD_NOT_IN_PROGRESS`).

### SI-3 — Atualizar o contrato dos endpoints de upload
- **Status:** completed
- **Tests:** 15 e2e passing (5 novos em `video-uploads-edge-cases.e2e-spec.ts`), 74 em `src/videos`
- **Observations:**
  - Fora do escopo: o bootstrap dos e2e (pipes e filtros globais de `main.ts`) e a função `authenticate` estão copiados entre os specs; vale extrair helpers numa tarefa própria.

### SI-4 — Baixar o vídeo com o tipo detectado no processamento
- **Status:** completed
- **Tests:** 19 passing (unit + integration do `VideosService`)
- **Observations:** none

### SI-5 — Remover a thumbnail quando o processamento falha de vez
- **Status:** completed
- **Tests:** 39 passing (`video-processing.service`, consumer e `src/queue`)
- **Observations:** none
