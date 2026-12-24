# task-nestjs-delivery-fixes — Progress

**Status:** in_progress
**SIs:** 4/4 completed

### SI-1 — Executar `npm test` em série
- **Status:** completed
- **Tests:** 330 passing (52 suites) em `npm test`, `npm run test:cov` e `npm test -- --runInBand`
- **Observations:** none

### SI-2 — Iniciar o worker pelo Docker Compose
- **Status:** completed
- **Tests:** sem testes próprios; com o worker ligado, `npm test` 330/330 e `npm run test:e2e` 75/75
- **Observations:**
  - Desvio do plano: `start:worker:dev` em `package.json` ganhou `exec`. Sem ele, o `sh` do `npm run` morria com o SIGTERM sem repassá-lo, e o worker não recebia o sinal. O critério de parada do plano (menos de 40s, sem código 137) passava mesmo assim.
  - Verificado: parada com saída 0, MP4 pequeno chegando a `ready` com metadados e thumbnail, e cópia limpa em projeto Compose isolado.
  - Não verificado: parada durante um job ativo (só a entrega do SIGTERM, medida com uma sonda temporária).

### SI-3 — Documentar os vídeos em `nestjs-project/CLAUDE.md`
- **Status:** completed
- **Tests:** no tests (documentação); as 8 rotas da seção conferem com `openapi.json`, e os valores foram lidos do código
- **Observations:** none

### SI-4 — Atualizar o `CLAUDE.md` da raiz e o diagrama de arquitetura
- **Status:** completed
- **Tests:** no tests (documentação); diagrama renderizado com `mermaid-cli`, sem erro e com os mesmos elementos
- **Observations:**
  - Os dois rótulos alterados ficaram mais curtos que o previsto e foram reposicionados, para não cobrir as caixas. Outras sobreposições do diagrama já existiam antes.
  - Fora do escopo: `next-frontend/CLAUDE.md` ainda cita "S3/MinIO — TBD".
