---
kind: task
name: task-nestjs-tests-lint
status: clean
issue_count: 0
sources_mtime:
  docs/tasks/task-nestjs-tests-lint/context.md: "2026-12-23T14:40:22-03:00"
  docs/decisions/technical-decisions-nestjs-tests-lint.md: "2026-12-23T14:39:48-03:00"
issues:
  - id: AMB-1
    status: resolved
    summary: "Meta do lint: zerar só os erros ou também os avisos"
    resolved_by: clarification
  - id: AMB-2
    status: resolved
    summary: "Se a correção pode alterar arquivos de apoio fora dos 9 listados"
    resolved_by: clarification
  - id: MD-1
    status: resolved
    summary: "Estratégia para os erros unbound-method em mocks do Jest"
    resolved_by: nestjs-tests-lint/TD-01
---

# task-nestjs-tests-lint — Validation

## Findings

_Base dos números citados: ESLint sem `--fix`, rodado no container em 2026-12-23 — 138 erros e 40 avisos em 9 arquivos._

### Inconsistencies

_None._

### Ambiguities

_None._

### Missing Decisions

_None._

### Inherited Constraint Conflicts

_None._

### Unresolved Open Questions

_None._

### UI Coverage Gaps

_None._ _(UI Inventory absent — UIG-N suppressed by construction.)_

## Resolved Issues

- **AMB-1** _(resolved_by clarification)_ — Meta do lint: zerar **erros e avisos** nos 9 arquivos (138 erros e 40 avisos).
- **AMB-2** _(resolved_by clarification)_ — Arquivos de apoio fora dos 9 podem ser alterados, **somente em `nestjs-project/src/test/`** e somente quando forem a origem do erro (caso conhecido: `src/test/mailpit.ts`).
- **MD-1** _(resolved_by nestjs-tests-lint/TD-01)_ — `unbound-method` em mocks do Jest: decidido como Option A (Mocks com tipo explícito).
