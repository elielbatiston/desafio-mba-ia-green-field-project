---
kind: task
name: task-nestjs-env-contract-docs
status: clean
issue_count: 0
sources_mtime:
  docs/tasks/task-nestjs-env-contract-docs/context.md: "2026-12-23T18:36:28-03:00"
  docs/decisions/technical-decisions-nestjs-env-contract-docs.md: "2026-12-23T18:36:02-03:00"
issues:
  - id: AMB-1
    status: resolved
    summary: "README: corrigir só os três pontos citados ou atualizar toda a fase 03"
    resolved_by: clarification
  - id: AMB-2
    status: resolved
    summary: "Se a task também sincroniza os tipos do frontend com o novo openapi.json"
    resolved_by: clarification
  - id: ICC-1
    status: resolved
    summary: "@ApiProperty nos DTOs de entrada diverge de openapi-docs-nestjs/TD-01"
    resolved_by: openapi-docs-nestjs/TD-01
  - id: MD-1
    status: resolved
    summary: "Como o openapi:export aplica o CLI plugin do @nestjs/swagger"
    resolved_by: nestjs-env-contract-docs/TD-01
---

# task-nestjs-env-contract-docs — Validation

## Findings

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

- **AMB-1** _(resolved_by clarification)_ — README: atualizar **tudo o que a fase 03 mudou**: os três pontos citados no escopo (worker, storage e fila como "planejados"; MinIO; `storage:setup` e comando do worker), mais o status da fase, os endpoints de vídeo, o serviço de storage na tabela de portas e os módulos novos na estrutura de pastas.
- **AMB-2** _(resolved_by clarification)_ — Tipos do frontend: **fora desta task**. A cópia do spec e a regeneração de `next-frontend/lib/api/types.gen.ts` ficam para uma tarefa separada.
- **ICC-1** _(resolved_by openapi-docs-nestjs/TD-01)_ — TD-01 **mantido, sem revisão**. A escolha anterior por `@ApiProperty` explícito foi desfeita: os DTOs de entrada continuam descritos pelo CLI plugin, e o `openapi:export` passa a aplicá-lo. O escopo em `context.md` foi ajustado.
- **MD-1** _(resolved_by nestjs-env-contract-docs/TD-01)_ — Como o `openapi:export` aplica o CLI plugin do `@nestjs/swagger`: decidido como Option A (Plugin no ts-node).
