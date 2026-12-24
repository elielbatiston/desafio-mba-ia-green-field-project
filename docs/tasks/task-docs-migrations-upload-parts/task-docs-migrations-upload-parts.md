---
kind: task
name: task-docs-migrations-upload-parts
test_specs_aware: true
sources_mtime:
  docs/tasks/task-docs-migrations-upload-parts/context.md: "2026-12-23T23:09:03-03:00"
  docs/decisions/technical-decisions-videos-edge-cases.md: "2026-12-23T18:10:51-03:00"
  docs/decisions/technical-decisions-phase-03-videos.md: "2026-12-23T10:36:18-03:00"
  docs/decisions/technical-decisions-nestjs-env-contract-docs.md: "2026-12-23T21:16:52-03:00"
  docs/phases/phase-03-videos/context.md: "2026-12-23T10:36:18-03:00"
  .claude/skills/testing-guide-nestjs-project/SKILL.md: "2026-12-17T20:56:54-03:00"
---

# Task — Ambiente no CLAUDE.md do backend e limite de partes no plano da fase 03

## Objective

> Migrations no nestjs-project/CLAUDE.md: o passo a passo de ambiente não cita migration:run; só o README.md cita. Quem seguir apenas o CLAUDE.md sobe a API sem as tabelas.
> 3. Plano desatualizado em um detalhe: ele ainda diz que a conclusão do upload aceita até 10.000 partes, mas o código limita a 160 desde a task videos-edge-cases.

**Escolhas do usuário:**

- Incluir no escopo o `.env` no `nestjs-project/CLAUDE.md`: o passo a passo também não cita `cp .env.example .env`. Segundo o `README.md`, o compose não sobe sem esse arquivo, então quem seguir só o `CLAUDE.md` em um clone novo para antes de chegar às migrations. O motivo é o mesmo do item das migrations.

---

## Step Implementations

### SI-1 — Completar o passo a passo de ambiente do CLAUDE.md do backend

**Description:** Faz quem segue só o `nestjs-project/CLAUDE.md`, em um clone novo, chegar à API com o `.env` e as tabelas criados. Cobre o item das migrations e o do `.env`.

**Technical actions:**

1. Em `nestjs-project/CLAUDE.md`, no bloco de "Development Environment", incluir `cp .env.example .env` antes do `docker compose up -d`. No comentário, em inglês como o resto do arquivo, dizer que é só na primeira vez e que o compose não sobe sem o arquivo
2. No mesmo bloco, incluir `docker compose exec nestjs-api npm run migration:run` entre o `npm install` e o `storage:setup`. No comentário, dizer que ele cria o schema do banco, que é obrigatório porque `synchronize` está desabilitado, e que deve ser rodado na primeira vez e sempre que houver migrations novas
3. Em "Container-only commands", incluir `npm run migration:run` junto de `npm run storage:setup`, com uma descrição curta no mesmo alinhamento
4. Não alterar o resto do arquivo nem o `README.md`, que já traz os dois comandos

**Tests:** _(empty — documentation only)_

**Dependencies:** none

**Acceptance criteria:**

- O passo a passo de "Development Environment" segue a ordem do `README.md`: `.env`, `docker compose up`, `npm install`, `migration:run`, `storage:setup` e `start:dev`
- O texto diz que a cópia do `.env` é só na primeira vez, para ninguém sobrescrever um `.env` já configurado
- O texto diz quando rodar as migrations: na primeira vez e quando houver migrations novas
- A lista de comandos do container inclui `npm run migration:run`
- Em uma cópia limpa do `nestjs-project`, `docker compose config` falha sem o `.env` e passa depois do comando de cópia documentado
- Em um banco vazio e temporário, `migration:run` termina com código 0 e cria as tabelas da aplicação, sem apagar nem alterar o banco de desenvolvimento

---

### SI-2 — Corrigir o limite de partes no plano da fase 03

**Description:** Faz o contrato de conclusão do upload, no plano da fase 03, dizer o limite que o código aplica. Cobre o segundo item do escopo.

**Technical actions:**

1. Em `docs/phases/phase-03-videos/phase-03-videos.md:588`, no corpo de `POST /videos/{publicId}/upload/complete`, trocar "1 a 10000 itens" por "1 a 160 itens" e manter o formato de cada item
2. Na mesma linha, explicar de onde vem o número: tamanho máximo do arquivo dividido pelo tamanho da parte, arredondado para cima (per `videos-edge-cases/TD-01`)
3. Conferir o valor em `nestjs-project/src/videos/video-upload.constants.ts` (`MAX_COMPLETED_PARTS`) antes de escrever. Se não for 160, parar e avisar
4. Não alterar o resto do arquivo nem o `progress.md` da fase, que registra o que foi observado na época

**Tests:** _(empty — documentation only)_

**Dependencies:** none

**Acceptance criteria:**

- O contrato de `POST /videos/{publicId}/upload/complete` no plano diz que `parts` aceita de 1 a 160 itens
- A linha explica como o máximo é calculado e cita `videos-edge-cases/TD-01`
- `phase-03-videos.md` não contém mais "10000" como limite de partes
- O limite do plano é igual ao valor de `MAX_COMPLETED_PARTS` e ao descrito no plano da task `videos-edge-cases`
- Só essa linha muda em `phase-03-videos.md`

---

## Dependency Map

```
SI-1 (root, independente)
SI-2 (root, independente)
```

As duas etapas alteram arquivos diferentes e podem ser feitas em qualquer ordem. Ordem sugerida: SI-1 → SI-2.

---

## Deliverables

- [ ] SI-1 — Completar o passo a passo de ambiente do CLAUDE.md do backend
- [ ] SI-2 — Corrigir o limite de partes no plano da fase 03

**Full test suites** (a partir de `nestjs-project/`, com `db`, `mailpit`, `storage` e `video-worker` em execução):

- [ ] Backend tests pass (`docker compose exec nestjs-api npm test`)
- [ ] E2E tests pass (`docker compose exec nestjs-api npm run test:e2e`)
- [ ] Type/compilation checks pass (`docker compose exec nestjs-api npx tsc --noEmit`)
- [ ] Lint passes, sem `--fix` (`docker compose exec nestjs-api npx eslint "{src,apps,libs,test}/**/*.ts"`)
