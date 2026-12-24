# task-nestjs-env-contract-docs — Progress

**Status:** in_progress
**SIs:** 5/5 completed

### SI-1 — Corrigir o ambiente Docker do backend
- **Status:** completed
- **Tests:** no tests
- **Observations:**
  - All 4 acceptance criteria checked. The startup-order one ran in a temporary Compose project (`si1verify`, no published ports, removed afterwards) to avoid stopping the running containers.

### SI-2 — Executar os testes e2e em série
- **Status:** completed
- **Tests:** 75 passing (6 e2e suites), with and without the extra `--runInBand`
- **Observations:** none

### SI-3 — Exportar o contrato com os DTOs de entrada completos
- **Status:** completed
- **Tests:** 13 passing (`src/openapi-export.integration-spec.ts`)
- **Observations:**
  - Besides what `### API Contracts` lists, five input DTO properties gained a `description` taken from their code comments (`introspectComments`).
  - `openapi-export.register.js` is outside the `npm run lint` globs (`{src,apps,libs,test}/**/*.ts`); only Prettier was run on it.

### SI-4 — Atualizar o README com a fase 03
- **Status:** completed
- **Tests:** no tests (documentation only; README backend commands run in order on an isolated Compose project from a clean copy: API answered 200, bucket created, worker process running)
- **Observations:**
  - Beyond the plan's actions, the README `npm test` command gained `-- --runInBand`: the text below it already said integration tests run in series.

### SI-5 — Marcar as entregas da fase 03
- **Status:** completed
- **Tests:** no tests (documentation only); phase 03 full suites all exit 0: unit/integration 330/330 (52 suites), E2E 75/75 (6 suites), `tsc --noEmit`, lint, build
- **Observations:** none
