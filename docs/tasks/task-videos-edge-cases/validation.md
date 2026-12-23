---
kind: task
name: task-videos-edge-cases
status: clean
issue_count: 0
sources_mtime:
  docs/tasks/task-videos-edge-cases/context.md: "2026-12-23T17:32:18-03:00"
  docs/decisions/technical-decisions-videos-edge-cases.md: "2026-12-23T17:31:52-03:00"
issues:
  - id: AMB-1
    status: resolved
    summary: "Resposta da listagem de partes quando o upload já foi montado no storage"
    resolved_by: clarification
  - id: AMB-2
    status: resolved
    summary: "Regra e resposta para partes intermediárias menores que 5 MiB"
    resolved_by: clarification
  - id: MD-1
    status: resolved
    summary: "Limite de partes na conclusão: reduzir o contrato ou aumentar o corpo aceito"
    resolved_by: videos-edge-cases/TD-01
---

# task-videos-edge-cases — Validation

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

- **AMB-1** _(resolved_by clarification)_ — Listagem de partes com o arquivo já montado no storage e o vídeo em `uploading`: responder **200**, com a lista de partes vazia e um campo novo que indica que o arquivo está montado e basta repetir a conclusão. Se o objeto não existir ou tiver tamanho diferente do declarado, responder 409 `UPLOAD_NOT_IN_PROGRESS`.
- **AMB-2** _(resolved_by clarification)_ — Partes intermediárias: na conclusão, toda parte, exceto a última, deve ter **o tamanho combinado no início do upload** (64 MiB hoje). Fora disso, responder 422 `INVALID_UPLOAD_PARTS`, mesmo que o storage aceite a parte. A regra cobre as partes menores que 5 MiB e não depende de reproduzir o erro 500 no SeaweedFS.
- **MD-1** _(resolved_by videos-edge-cases/TD-01)_ — Número máximo de partes na conclusão: decidido como Option A (Limite derivado do tamanho do arquivo).
