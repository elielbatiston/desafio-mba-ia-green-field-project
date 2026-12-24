# task-docs-delivery-fixes — Progress

**Status:** in_progress
**SIs:** 2/2 completed

### SI-1 — Corrigir o Object Storage na documentação do frontend
- **Status:** completed
- **Tests:** no tests
- **Observations:**
  - `next-frontend/CLAUDE.md:116` diz "All client traffic flows through same-origin Route Handlers", o que fica impreciso com o envio e a reprodução direto no storage (linha 139). O plano só cobria a linha 139; trocado depois para "All API traffic", a pedido de quem solicitou a task.
  - `.claude/skills/testing-guide-next-frontend/SKILL.md` diz que o Playwright não está instalado, mas `@playwright/test`, `playwright.config.ts` e o script `test:e2e` existem. Fora do escopo.

### SI-2 — Registrar a correção do lint no `progress.md` da fase 03
- **Status:** completed
- **Tests:** no tests
- **Observations:** none
