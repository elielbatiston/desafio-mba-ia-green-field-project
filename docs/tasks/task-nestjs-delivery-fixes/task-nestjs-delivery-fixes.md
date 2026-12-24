---
kind: task
name: task-nestjs-delivery-fixes
test_specs_aware: true
sources_mtime:
  docs/tasks/task-nestjs-delivery-fixes/context.md: "2026-12-23T21:53:57-03:00"
  docs/decisions/technical-decisions-phase-03-videos.md: "2026-12-23T10:36:18-03:00"
  docs/decisions/technical-decisions-nestjs-env-contract-docs.md: "2026-12-23T21:16:52-03:00"
  docs/decisions/technical-decisions-videos-edge-cases.md: "2026-12-23T18:10:51-03:00"
  docs/phases/phase-03-videos/context.md: "2026-12-23T10:36:18-03:00"
  .claude/skills/testing-guide-nestjs-project/SKILL.md: "2026-12-17T20:56:54-03:00"
---

# Task — Correções do nestjs-project antes da entrega

## Objective

> O principal problema é que npm test, do jeito que está escrito no critério, falha, e suíte vermelha é reprova automática. Há mais dois pontos a acertar: a seção de vídeos no CLAUDE.md e o worker, que sobe parado.
>
> Corrigir antes de entregar
>
> 1. npm test falha: 79 de 330 testes, em 15 suítes.
> - Os testes de integração rodam em paralelo no mesmo banco e um atrapalha o outro. Com npm test -- --runInBand, passam 330 de 330.
> - O README e o CLAUDE.md avisam sobre a flag, mas o avaliador pode rodar o comando puro.
> - Correção: colocar --runInBand no script test do package.json, como já foi feito no test:e2e.
>
> 2. O CLAUDE.md não tem a seção de vídeos pedida.
> - Há só menções soltas a worker, storage e fila. Faltam o fluxo de upload, o ciclo de status, as rotas, as filas e a regra de acesso só do dono.
> - Ele também aponta para o software-arch.mermaid, que ainda diz "S3 or MinIO" e fila "TBD". O código usa SeaweedFS e pg-boss.
>
> 3. O worker não processa nada só com docker compose up.
> - O container sobe, mas roda tail -f /dev/null; é preciso iniciar o processo à mão. A API já funcionava assim no projeto base, e o README avisa.
> - Mesmo assim, o critério pede o worker "subindo via docker compose". O mais seguro é dar ao serviço um command que inicie o worker.
>
> Critérios
>
> | Critério | Situação |
> |----------|----------|
> | Decisões técnicas resolvidas e justificadas (7) | ✅ |
> | Pasta da fase completa, validation.md em clean | ✅ |
> | Plano com 14 SIs, specs, Dependency Map e Deliverables | ✅ |
> | Upload de até 10GB direto ao storage, com rascunho no início | ✅ |
> | Metadados e thumbnail automáticos | ✅ com o worker iniciado |
> | URL única (public_id com índice único e nova tentativa) | ✅ |
> | Streaming com Range e download | ✅ |
> | Ciclo de status no banco | ✅ |
> | Storage, fila e worker no Compose | ⚠️ item 3 |
> | Migration e entidade ligada ao canal | ✅ |
> | npm run test:e2e | ✅ 75/75 |
> | npm test | ❌ item 1 |
> | tsc e lint | ✅ os dois com código 0 |
> | Sem commit direto na main | ✅ só merges vindos da dev |
> | CLAUDE.md com seção de vídeos | ❌ item 2 |
> | Outra ferramenta de IA | Não se aplica |
>
> Observações menores
>
> - Git Flow: os 3 commits de planejamento (f15e94f, e84dc72, 6b57a18) foram direto na dev, sem branch. Não é reprova automática, e eu não reescreveria o histórico por isso.
> - Rascunho: o status fica em dois campos: publication_status = draft e processing_status = uploading → processing → ready/failed. A decisão TD-05 justifica isso; vale explicar na seção de vídeos.
>
> O que não testei
>
> Não enviei um arquivo real de 10GB, nem rodei o fluxo completo com API e worker ligados. Nesses pontos, me baseei no código e nos testes automatizados, que usam banco, storage e FFmpeg reais.

**Escolhas do usuário:**

- A seção de vídeos completa fica em `nestjs-project/CLAUDE.md`. O `CLAUDE.md` da raiz ganha uma seção curta que aponta para ela.
- O plano abaixo foi aprovado como solução para os três itens.

**Item 1 — `npm test` em série:**

- Em `nestjs-project/package.json`, acrescentar `--runInBand` ao script `test`, e também a `test:cov` e `test:watch`, que rodam as mesmas suítes.
- Tirar o `-- --runInBand` dos comandos em `README.md` e `nestjs-project/CLAUDE.md`, e ajustar a sugestão da seção 9 de `.claude/skills/testing-guide-nestjs-project/references/gotchas.md`.

**Item 2 — documentação de vídeos:**

- Upload: `POST /videos` cria o rascunho e abre o multipart; a API assina as partes (64 MiB, URLs de 1h); o cliente envia direto ao storage; a conclusão muda o status e publica o job na mesma transação. Limite de 10GB, MP4 ou WebM, prazo de 24h.
- Status em dois campos: `publication_status` = `draft`; `processing_status` = `uploading → processing → ready | failed`. Em `failed`, `UNSUPPORTED_FORMAT` remove o arquivo original e `PROCESSING_ERROR` o mantém. Cancelar o upload ou deixar o prazo vencer apaga o registro.
- Rotas: as 8 de `src/videos/video-uploads.controller.ts` e `src/videos/videos.controller.ts`.
- Filas, conforme `src/queue/queue.constants.ts`: `video-processing`, `video-processing-dlq` e `video-upload-cleanup` (de hora em hora).
- Acesso: todas as rotas exigem JWT e só atendem o dono. Vídeo de outra pessoa responde 404 (`VideosService.findOwned`); reprodução e download antes de `ready` respondem 409.
- `docs/diagrams/software-arch.mermaid`: storage passa a SeaweedFS (S3 API) e fila a pg-boss (PostgreSQL). As relações também mudam: a API assina URLs, e o frontend envia e lê os arquivos no storage.

**Item 3 — worker iniciado pelo Compose:**

- Solução prevista para o serviço `video-worker` em `nestjs-project/compose.yaml`, ainda não executada:

  ```yaml
  init: true
  command: >
    sh -c 'until [ -f node_modules/.package-lock.json ]; do sleep 2; done;
    exec npm run start:worker:dev'
  stop_grace_period: 40s
  ```

- A espera existe porque, em um clone novo, o `docker compose up -d` vem antes do `npm install`. Sem ela, o `node --watch` falharia e só tentaria de novo quando um arquivo mudasse.
- `init` e os 40s existem para o SIGTERM chegar ao processo e o pg-boss usar os 30s que espera pelo job ativo.
- As suítes de integração usam schemas próprios do pg-boss, e as e2e já aceitam o worker em execução.
- `README.md` e `nestjs-project/CLAUDE.md` deixam de pedir o início manual do worker, que criaria um segundo processo. A regra de não iniciar o worker junto com o ambiente e a verificação do container também mudam.
- A API continua com início manual.

**Verificação esperada na implementação:**

- Com o worker ligado, `npm test` e `npm run test:e2e` passam sem flags extras; `npx tsc --noEmit` e `npm run lint` saem com código 0.
- Em uma cópia limpa, com projeto Compose isolado e seguindo o README, o worker inicia sozinho depois do `npm install`.
- Com API e worker ligados, um MP4 pequeno enviado pela API chega a `ready` com metadados e thumbnail.
- `docker compose stop video-worker` encerra o processo sem esperar o limite de 40s.

**Fora do escopo:** o histórico do Git, o envio de um arquivo real de 10GB e a menção a "S3/MinIO — TBD" em `next-frontend/CLAUDE.md:139`, que fica para uma tarefa separada.

---

## Step Implementations

### SI-1 — Executar `npm test` em série

**Description:** Faz `npm test` passar sem argumentos extras. As suítes de integração dividem o mesmo banco e falham quando rodam em paralelo. Cobre o item 1 do escopo.

**Technical actions:**

1. Em `nestjs-project/package.json`, acrescentar `--runInBand` ao final dos scripts `test`, `test:watch` e `test:cov`, como já está em `test:e2e`
2. Em `README.md`, na seção de testes do backend, trocar `npm test -- --runInBand` por `npm test` e dizer que os scripts já rodam em série
3. Em `nestjs-project/CLAUDE.md`, atualizar "Test execution" e os comentários de `test`, `test:watch` e `test:cov` em "Commands": os scripts já trazem a flag e rodam testes unitários e de integração. Manter a explicação de por que a execução paralela falha
4. Na seção 9 de `.claude/skills/testing-guide-nestjs-project/references/gotchas.md`, trocar a sugestão de acrescentar `--runInBand` pela informação de que os scripts já a usam

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| Scripts `test` e `test:cov` | Unit + Integration: suítes existentes, sem alteração | `src/**/*.spec.ts`, `src/**/*.integration-spec.ts` |

**Dependencies:** none

**Acceptance criteria:**

- `docker compose exec nestjs-api npm test`, sem argumento extra, executa todas as suítes unitárias e de integração e termina com código 0
- `docker compose exec nestjs-api npm run test:cov`, sem argumento extra, termina com código 0 e gera o relatório de cobertura
- `npm test -- --runInBand`, forma usada em planos anteriores, continua funcionando
- `npm test -- <caminho de um spec>` executa só esse arquivo
- `README.md` e `nestjs-project/CLAUDE.md` não pedem mais a flag em nenhum comando `npm test`

---

### SI-2 — Iniciar o worker pelo Docker Compose

**Description:** Faz o serviço `video-worker` processar vídeos só com `docker compose up -d`, sem comando manual. Cobre o item 3 do escopo.

**Technical actions:**

1. Em `nestjs-project/compose.yaml`, no serviço `video-worker` (container próprio, per `phase-03-videos/TD-04`), acrescentar `init: true`, `stop_grace_period: 40s` e o `command` previsto no Objective: esperar `node_modules/.package-lock.json` existir e então executar `npm run start:worker:dev`. Os 40s cobrem os 30s que o pg-boss espera pelo job ativo (per `phase-03-videos/TD-03`)
2. Em `README.md`, tirar de "Como rodar" o início manual do worker e trocar a nota "sobe parado" por: o worker inicia sozinho quando as dependências estão instaladas, e `docker compose logs -f video-worker` mostra o que ele está fazendo
3. Em `nestjs-project/CLAUDE.md`, atualizar "Environment Startup Verification": o worker sobe junto com o ambiente, e só o servidor da API depende de pedido explícito. A verificação do container passa a conferir o processo do worker, e não só o FFmpeg
4. Em `nestjs-project/CLAUDE.md`, tirar o comando manual de "Development Environment" e avisar que executá-lo cria um segundo worker. Manter a explicação sobre `node --watch` e `dist/`
5. Verificar o início em uma cópia limpa do repositório, com projeto Compose isolado e sem portas publicadas, para não parar os containers em uso

**Tests:** _(empty — Infra; the existing suites run with the worker on, as part of the acceptance criteria)_

**Dependencies:** SI-1 — a verificação com o worker ligado usa `npm test` sem argumentos extras

**Acceptance criteria:**

- Com as dependências instaladas, `docker compose up -d` deixa um único processo de worker em execução, e `docker compose logs video-worker` mostra `Worker started`
- Em uma cópia limpa, seguindo o README na ordem, o worker inicia sozinho depois do `npm install` e continua em execução antes e depois de `migration:run` e `storage:setup`
- Com API e worker ligados, um MP4 pequeno enviado pela API passa de `processing` a `ready`, com duração, dimensões, codecs, container, tamanho e thumbnail preenchidos
- `docker compose stop video-worker`, sem job ativo, termina em menos de 40s, e o container não sai com código 137 (SIGKILL)
- Com o worker ligado, `npm test` e `npm run test:e2e` terminam com código 0
- `docker compose up -d` continua sem iniciar o servidor da API

---

### SI-3 — Documentar os vídeos em `nestjs-project/CLAUDE.md`

**Description:** Acrescenta a seção `## Videos`, em inglês como o resto do arquivo, com tudo o que o item 2 do escopo diz que falta. Os valores vêm do código atual.

**Technical actions:**

1. Descrever o upload: `POST /videos` cria o rascunho e abre o multipart; a API assina as partes; o cliente envia direto ao storage (per `phase-03-videos/TD-02`); a conclusão muda o status e publica o job na mesma transação (per `phase-03-videos/TD-03`). Incluir limite de 10GB, formatos aceitos (per `phase-03-videos/TD-06`), partes de 64 MiB, a exigência do tamanho combinado de cada parte (per `videos-edge-cases/TD-01`), validade das URLs e prazo de 24h
2. Descrever o status em dois campos e o motivo da separação (per `phase-03-videos/TD-05`): `publication_status` = `draft`; `processing_status` = `uploading → processing → ready | failed`. Explicar `UNSUPPORTED_FORMAT`, que remove o original, `PROCESSING_ERROR`, que o mantém, e que cancelar ou deixar o prazo vencer apaga o registro
3. Listar as 8 rotas de `src/videos/video-uploads.controller.ts` e `src/videos/videos.controller.ts`, com método, caminho e finalidade
4. Listar as filas de `src/queue/queue.constants.ts`, com quem publica, quem consome e as tentativas: `video-processing`, `video-processing-dlq` e `video-upload-cleanup` (de hora em hora)
5. Descrever o acesso só do dono (per `phase-03-videos/TD-06`): toda rota exige JWT; vídeo de outra pessoa responde `404`; reprodução e download antes de `ready` respondem `409`

**Tests:** _(empty — documentation only; the content is checked against the code and `openapi.json`)_

**Dependencies:** SI-2 — a seção descreve o worker como parte do ambiente, e os dois SIs editam o mesmo arquivo

**Acceptance criteria:**

- `nestjs-project/CLAUDE.md` tem uma seção `## Videos` que cobre upload, status, rotas, filas e acesso
- As 8 rotas listadas existem em `openapi.json` com o mesmo método e caminho, e nenhuma rota de vídeo do contrato está ausente
- Os nomes das filas, os limites, os prazos e o número de tentativas citados são iguais aos valores do código
- A seção explica por que o rascunho usa dois campos de status, e não um só
- A seção diz qual resposta recebe quem pede o vídeo de outra pessoa e quem pede a reprodução antes de `ready`

---

### SI-4 — Atualizar o `CLAUDE.md` da raiz e o diagrama de arquitetura

**Description:** Leva o resumo de vídeos ao `CLAUDE.md` da raiz e corrige o diagrama para o qual ele aponta. Completa o item 2 do escopo.

**Technical actions:**

1. Em `CLAUDE.md`, acrescentar uma seção curta de vídeos, em inglês: envio direto ao storage, ciclo de status, processamento pelo worker e acesso só do dono, com link para a seção `## Videos` de `nestjs-project/CLAUDE.md`. Não repetir rotas, limites nem filas
2. Em `docs/diagrams/software-arch.mermaid`, trocar a tecnologia do storage de "S3 or MinIO" para SeaweedFS com API S3 (per `phase-03-videos/TD-01`) e a da fila de "TBD" para pg-boss no PostgreSQL (per `phase-03-videos/TD-03`)
3. No mesmo diagrama, corrigir as relações com o storage (per `phase-03-videos/TD-02`): a API assina URLs e gerencia o multipart, e o frontend envia e lê os arquivos por essas URLs. Manter os elementos, as cores e o layout

**Tests:** _(empty — documentation only)_

**Dependencies:** SI-3 — o resumo aponta para a seção criada lá

**Acceptance criteria:**

- O `CLAUDE.md` da raiz tem uma seção de vídeos, e o link dela abre a seção completa em `nestjs-project/CLAUDE.md`
- `docs/diagrams/software-arch.mermaid` não contém "MinIO" nem "TBD"
- O diagrama não indica que os arquivos de vídeo passam pela API
- O diagrama é renderizado sem erro de sintaxe, com os mesmos elementos de antes

---

## Dependency Map

```
SI-1 (root)
└── SI-2 — depende de SI-1 (a verificação com o worker ligado usa `npm test` puro)
    └── SI-3 — depende de SI-2 (a seção descreve o worker já iniciado pelo Compose)
        └── SI-4 — depende de SI-3 (o resumo da raiz aponta para a seção completa)
```

Ordem linear de implementação: SI-1 → SI-2 → SI-3 → SI-4.

---

## Deliverables

- [ ] SI-1 — Executar `npm test` em série
- [ ] SI-2 — Iniciar o worker pelo Docker Compose
- [ ] SI-3 — Documentar os vídeos em `nestjs-project/CLAUDE.md`
- [ ] SI-4 — Atualizar o `CLAUDE.md` da raiz e o diagrama de arquitetura

**Full test suites** (a partir de `nestjs-project/`, com `db`, `mailpit`, `storage` e `video-worker` em execução):

- [ ] Backend tests pass (`docker compose exec nestjs-api npm test`)
- [ ] E2E tests pass (`docker compose exec nestjs-api npm run test:e2e`)
- [ ] Type/compilation checks pass (`docker compose exec nestjs-api npx tsc --noEmit`)
- [ ] Lint passes (`docker compose exec nestjs-api npm run lint`)
- [ ] Project builds successfully (`docker compose exec nestjs-api npm run build`)
