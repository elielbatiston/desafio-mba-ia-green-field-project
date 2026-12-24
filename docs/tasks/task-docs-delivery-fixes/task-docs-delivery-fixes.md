---
kind: task
name: task-docs-delivery-fixes
test_specs_aware: true
sources_mtime:
  docs/tasks/task-docs-delivery-fixes/context.md: "2026-12-23T22:46:18-03:00"
  docs/decisions/technical-decisions-nestjs-tests-lint.md: "2026-12-23T17:12:35-03:00"
  docs/decisions/technical-decisions-phase-03-videos.md: "2026-12-23T10:36:18-03:00"
  docs/phases/phase-03-videos/context.md: "2026-12-23T10:36:18-03:00"
  .claude/skills/testing-guide-next-frontend/SKILL.md: "2026-12-17T20:56:54-03:00"
  .claude/skills/testing-guide-nestjs-project/SKILL.md: "2026-12-17T20:56:54-03:00"
---

# Task — Correções de documentação antes da entrega

## Objective

> Ressalvas
>
> 1. next-frontend/CLAUDE.md:139 está desatualizado. Ainda diz "Object Storage (S3/MinIO) — TBD", mas o projeto usa SeaweedFS. É o ponto mais importante, porque inconsistência no CLAUDE.md consta na lista de reprova automática.
> 2. O progress.md da fase termina com "Lint: falha aceita como pendência". Isso já foi resolvido na task nestjs-tests-lint, mas quem ler só esse arquivo pode achar que o lint está quebrado.

**Escolhas do usuário:**

- Incluir no escopo `.claude/skills/testing-guide-next-frontend/references/external-systems.md:10`, que também diz "Object Storage (S3/MinIO)". É a mesma inconsistência do item 1: o projeto usa SeaweedFS.
- Corrigir também a linha 5 do mesmo `external-systems.md`, que diz que o navegador nunca fala diretamente com o Object Storage. Vale a decisão da fase 03 (`phase-03-videos/TD-02` e `TD-06`): o envio, a reprodução e o download vão direto ao storage por URLs assinadas.

---

## Step Implementations

### SI-1 — Corrigir o Object Storage na documentação do frontend

**Description:** Faz a documentação do `next-frontend` dizer qual storage o projeto usa e como o navegador chega a ele. Cobre o item 1 do escopo e as duas linhas de `external-systems.md`.

**Technical actions:**

1. Em `next-frontend/CLAUDE.md:139`, trocar a frase "S3/MinIO — TBD", em inglês como o resto do arquivo: os arquivos de vídeo ficam no Object Storage (SeaweedFS, API S3, per `phase-03-videos/TD-01`); a API assina URLs temporárias, e o navegador envia, reproduz e baixa direto do storage (per `phase-03-videos/TD-02` e `phase-03-videos/TD-06`). Dizer que as telas de vídeo ainda não existem no `next-frontend`
2. No mesmo trecho, deixar claro que isso não abre exceção ao modelo BFF: o pedido da URL assinada passa pelos Route Handlers, e só os bytes do arquivo vão direto ao storage
3. Em `.claude/skills/testing-guide-next-frontend/references/external-systems.md:5`, separar os dois casos: o navegador nunca chama a API NestJS diretamente, mas acessa o storage por URLs assinadas quando houver telas de vídeo (per `phase-03-videos/TD-02`)
4. Na linha 10 do mesmo arquivo, trocar "S3/MinIO" por "SeaweedFS, S3 API" (per `phase-03-videos/TD-01`). Manter a estratégia de teste da linha: fake, ainda não configurado

**Tests:** _(empty — documentation only)_

**Dependencies:** none

**Acceptance criteria:**

- `next-frontend/CLAUDE.md` cita SeaweedFS como Object Storage e não contém "MinIO" nem "TBD"
- `next-frontend/CLAUDE.md` diz que envio, reprodução e download vão direto ao storage por URLs assinadas, e mantém a regra de que o navegador nunca chama a API NestJS diretamente
- `external-systems.md` não contém "MinIO" nem afirma que o navegador nunca acessa o Object Storage
- Os dois arquivos concordam com o `CLAUDE.md` da raiz sobre o storage e sobre o caminho dos arquivos de vídeo
- Nenhum dos dois arquivos dá a entender que as telas de vídeo já existem no `next-frontend`

---

### SI-2 — Registrar a correção do lint no `progress.md` da fase 03

**Description:** Faz quem ler só o `progress.md` da fase 03 saber que o lint já passa. Cobre o item 2 do escopo.

**Technical actions:**

1. Rodar o lint do `nestjs-project` sem `--fix`, para confirmar que ele passa antes de escrever isso: `docker compose exec nestjs-api npx eslint "{src,apps,libs,test}/**/*.ts"`. Se falhar, parar e avisar, sem alterar o arquivo
2. Em `docs/phases/phase-03-videos/progress.md`, na linha de lint de "Verificação final", começar pela situação atual: resolvido depois da fase, na task `nestjs-tests-lint` (per `nestjs-tests-lint/TD-01`), com link para `docs/tasks/task-nestjs-tests-lint/progress.md`
3. Na mesma linha, manter o registro do encerramento da fase (138 erros e 40 avisos em 9 arquivos de teste, nenhum introduzido por ela) e tirar "Corrigir em tarefa separada"
4. Não alterar o resto do arquivo. A observação da linha 29 fica como está: ela registra o que acontecia naquela etapa

**Tests:** _(empty — documentation only)_

**Dependencies:** none

**Acceptance criteria:**

- O lint do `nestjs-project`, rodado sem `--fix`, termina com código 0
- A linha de lint da "Verificação final" diz que a pendência foi resolvida antes de citar os números antigos
- O link da linha abre o `progress.md` da task `nestjs-tests-lint`
- Os números registrados no encerramento da fase continuam no arquivo
- Só essa linha muda em `docs/phases/phase-03-videos/progress.md`

---

## Dependency Map

```
SI-1 (root, independente)
SI-2 (root, independente)
```

As duas etapas alteram arquivos diferentes e podem ser feitas em qualquer ordem. Ordem sugerida: SI-1 → SI-2.

---

## Deliverables

- [ ] SI-1 — Corrigir o Object Storage na documentação do frontend
- [ ] SI-2 — Registrar a correção do lint no `progress.md` da fase 03

**Full test suites — frontend** (a partir de `next-frontend/`, com o container em execução):

- [ ] Frontend tests pass (`docker compose exec next-frontend npm test`)
- [ ] E2E tests pass (no host: `npx playwright test`, com o servidor iniciado com `MSW_ENABLED=true`)
- [ ] Type/compilation checks pass (`docker compose exec next-frontend npx tsc --noEmit`)
- [ ] Lint passes (`docker compose exec next-frontend npm run lint`)

**Full test suites — backend** (a partir de `nestjs-project/`, com `db`, `mailpit`, `storage` e `video-worker` em execução):

- [ ] Backend tests pass (`docker compose exec nestjs-api npm test`)
- [ ] E2E tests pass (`docker compose exec nestjs-api npm run test:e2e`)
- [ ] Type/compilation checks pass (`docker compose exec nestjs-api npx tsc --noEmit`)
- [ ] Lint passes, sem `--fix` (`docker compose exec nestjs-api npx eslint "{src,apps,libs,test}/**/*.ts"`)
