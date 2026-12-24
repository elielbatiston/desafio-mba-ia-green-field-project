# task-docs-delivery-fixes — Progress

**Status:** in_progress
**SIs:** 1/2 completed

### SI-1 — Corrigir o Object Storage na documentação do frontend
- **Status:** completed
- **Tests:** no tests
- **Observations:**
  - `next-frontend/CLAUDE.md:116` diz "All client traffic flows through same-origin Route Handlers", o que fica impreciso com o envio e a reprodução direto no storage (linha 139). Não alterado: o plano só cobre a linha 139.
  - `.claude/skills/testing-guide-next-frontend/SKILL.md` diz que o Playwright não está instalado, mas `@playwright/test`, `playwright.config.ts` e o script `test:e2e` existem. Fora do escopo.

### SI-2 — Registrar a correção do lint no `progress.md` da fase 03
- **Status:** pending
- **Tests:** no tests
- **Observations:** none
