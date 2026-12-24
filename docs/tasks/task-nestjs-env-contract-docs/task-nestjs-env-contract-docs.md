---
kind: task
name: task-nestjs-env-contract-docs
test_specs_aware: true
sources_mtime:
  docs/tasks/task-nestjs-env-contract-docs/context.md: "2026-12-23T18:36:28-03:00"
  docs/tasks/task-nestjs-env-contract-docs/library-refs.md: "2026-12-23T18:36:14-03:00"
  docs/decisions/technical-decisions-nestjs-env-contract-docs.md: "2026-12-23T18:36:02-03:00"
  docs/decisions/technical-decisions-openapi-docs-nestjs.md: "2026-12-17T20:56:54-03:00"
  docs/decisions/technical-decisions-next-frontend-openapi-typing.md: "2026-12-17T20:56:54-03:00"
  docs/decisions/technical-decisions-phase-03-videos.md: "2026-12-23T10:36:18-03:00"
  docs/phases/phase-03-videos/context.md: "2026-12-23T10:36:18-03:00"
  .claude/skills/testing-guide-nestjs-project/SKILL.md: "2026-12-17T20:56:54-03:00"
---

# Task — Ambiente, contrato OpenAPI e documentação do nestjs-project

## Objective

> **Vale corrigir**
>
> 1. `.env.example` quebra o Docker Compose: a linha 23 (`MAIL_FROM`) faz o `docker compose --env-file .env.example config` falhar. Quem copiar o arquivo para `.env` não sobe o ambiente. A correção é envolver o valor inteiro em aspas simples.
> 2. `openapi.json` incompleto: os DTOs de entrada saem sem propriedades, tanto os de vídeo quanto os de autenticação. Precisa ser corrigido antes de o frontend consumir o contrato.
> 3. `README.md` desatualizado: ainda diz que worker, storage e fila estão "planejados", cita MinIO (o projeto usa SeaweedFS) e não explica o `storage:setup` nem como iniciar o worker.
>
> **Menores**
>
> 4. O `nestjs-project/CLAUDE.md` diz que `test:e2e` já usa `--runInBand`, mas o script não usa. Foi isso que causou as falhas acima.
> 5. No `compose.yaml`, o `nestjs-api` não declara `depends_on` do `storage`.
> 6. Os itens de "Deliverables" em `phase-03-videos.md` continuam desmarcados.
>
> **Escolha do usuário para o item 2:** manter `openapi-docs-nestjs/TD-01` e fazer o `openapi:export` aplicar o CLI plugin do `@nestjs/swagger`, sem anotar os DTOs de entrada com `@ApiProperty`.

---

## Step Implementations

### SI-1 — Corrigir o ambiente Docker do backend

**Description:** Faz o `.env.example` ser aceito pelo Docker Compose e garante que a API só inicie com o storage pronto. Cobre os itens 1 e 5 do escopo.

**Technical actions:**

1. Em `nestjs-project/.env.example`, linha 23, envolver o valor inteiro em aspas simples: `MAIL_FROM='"StreamTube" <noreply@streamtube.com>'`. As aspas duplas internas fazem parte do valor e continuam iguais ao padrão de `src/config/mail.config.ts`
2. Em `nestjs-project/compose.yaml`, acrescentar `storage` com `condition: service_healthy` ao `depends_on` do `nestjs-api`, como o `video-worker` já faz. O healthcheck do `storage` já existe (per `phase-03-videos/TD-01`)

**Tests:** _(empty — Infra; checked with `docker compose config`, which does not run inside the test container)_

**Dependencies:** none

**Acceptance criteria:**

- `docker compose --env-file .env.example config`, a partir de `nestjs-project/`, termina com código 0
- Lido pelo `dotenv`, o `MAIL_FROM` de `.env.example` resulta em `"StreamTube" <noreply@streamtube.com>`, com as aspas duplas e sem as simples
- `docker compose config` mostra `storage` com `condition: service_healthy` entre as dependências do `nestjs-api`
- `docker compose up -d nestjs-api`, com todos os serviços parados, inicia também o `storage`, e o `nestjs-api` só inicia depois que ele fica `healthy`

---

### SI-2 — Executar os testes e2e em série

**Description:** Faz o script `test:e2e` se comportar como o `nestjs-project/CLAUDE.md` já descreve. As suítes e2e dividem o mesmo banco e falham quando rodam em paralelo.

**Technical actions:**

1. Em `nestjs-project/package.json`, acrescentar `--runInBand` ao final do script `test:e2e`. O `CLAUDE.md` não muda, porque já descreve o comportamento desejado

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| Script `test:e2e` | E2E: suítes existentes, sem alteração | `test/*.e2e-spec.ts` |

**Dependencies:** none

**Acceptance criteria:**

- `docker compose exec nestjs-api npm run test:e2e`, sem argumento extra, executa as suítes uma por vez, e todas passam
- `docker compose exec nestjs-api npm run test:e2e -- --runInBand`, forma usada em planos anteriores, continua funcionando

---

### SI-3 — Exportar o contrato com os DTOs de entrada completos

**Description:** Faz o `openapi:export` aplicar o CLI plugin do `@nestjs/swagger` e publica o `openapi.json` corrigido. Hoje o script roda com `ts-node` puro, e só o `nest build` aplica o plugin.

**Technical actions:**

1. Criar `nestjs-project/openapi-export.register.js`, que registra o `ts-node` com a opção `transformers` em forma de função, chamando `require('@nestjs/swagger/plugin').before(options, program)`, e depois carrega `tsconfig-paths/register` (per `nestjs-env-contract-docs/TD-01`). As opções vêm de `compilerOptions.plugins` em `nest-cli.json`, na entrada `@nestjs/swagger`, para não duplicar a configuração
2. Em `nestjs-project/package.json`, trocar `openapi:export` por `node -r ./openapi-export.register.js src/openapi-export.ts`
3. Em `src/openapi-export.ts`, aceitar o caminho de saída como primeiro argumento da linha de comando. Sem argumento, o destino continua `openapi.json`
4. Em `src/openapi-export.integration-spec.ts`, trocar a chamada direta a `exportSpec` pela execução de `npm run openapi:export -- <arquivo temporário>` em um processo separado, porque o plugin não roda dentro do Jest. Manter as verificações atuais e acrescentar as da tabela abaixo
5. Executar `npm run openapi:export` e conferir que o diff de `openapi.json` traz só o que está em `### API Contracts`. Nenhum DTO de entrada recebe `@ApiProperty` (per `openapi-docs-nestjs/TD-01`)

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| Script `openapi:export` | Integration: processo separado e banco real — todo corpo de requisição aponta para um schema com propriedades, inclusive os aninhados; `token` em `confirm-email`; limites de `RegisterDto` e `InitiateUploadDto` | `src/openapi-export.integration-spec.ts` |

A verificação dos corpos percorre todas as rotas do documento, sem lista fixa de DTOs, para que um DTO novo sem propriedades também falhe.

**Dependencies:** none

**Acceptance criteria:**

- `npm run openapi:export` termina com código 0, e nenhum schema usado como corpo de requisição em `openapi.json` fica com `properties` vazio
- `openapi.json` declara os campos, os obrigatórios e os limites de cada endpoint listado em `### API Contracts`
- `openapi.json` declara `token` como parâmetro de query obrigatório em `GET /auth/confirm-email`
- Com um caminho como argumento, o script grava nesse caminho e não altera `openapi.json`
- As respostas e os erros já documentados continuam com o mesmo conteúdo, exceto a resposta `200` de `GET /`, que passa a ser `string`
- Executar o script duas vezes seguidas gera arquivos idênticos

---

### SI-4 — Atualizar o README com a fase 03

**Description:** Alinha o `README.md` da raiz a tudo o que a fase 03 mudou (resolução de AMB-1, `validation.md`), incluindo os passos sem os quais o backend não sobe ou não processa vídeos.

**Technical actions:**

1. Em "Arquitetura", descrever como existentes o worker (FFmpeg, container `video-worker`, per `phase-03-videos/TD-04`), o storage (SeaweedFS com API S3, per `phase-03-videos/TD-01`) e a fila (pg-boss no próprio PostgreSQL, per `phase-03-videos/TD-03`). Remover "planejado" e MinIO, e incluir vídeos na linha do banco
2. Em "Como rodar", acrescentar na ordem de uso: copiar `.env.example` para `.env` antes do `docker compose up -d`; `docker compose exec nestjs-api npm run storage:setup`, uma vez por volume novo de storage; e `docker compose exec -d video-worker npm run start:worker:dev`. Explicar que o container do worker sobe parado e que, sem esse comando, os vídeos ficam em `processing`. Incluir o storage (porta 8333) na tabela de serviços
3. Em "Funcionalidades implementadas", acrescentar a fase 03 (só backend) com as 8 rotas de `src/videos/`: início, assinatura de partes, listagem de partes, conclusão e cancelamento do upload; consulta, reprodução e download
4. Em "Estrutura do Projeto", incluir `phase-03-videos/`, `docs/tasks/` e os módulos `core/`, `queue/`, `storage/`, `swagger/`, `video-processing/` e `videos/`, e atualizar a descrição do `compose.yaml`
5. Em "Fases do Projeto" e "Stack Tecnológica", marcar a fase 03 como concluída no backend e incluir SeaweedFS, pg-boss e FFmpeg

**Tests:** _(empty — documentation only; the documented commands are run in the acceptance criteria)_

**Dependencies:** SI-1 — copiar `.env.example` só funciona depois da correção; SI-2 — o README afirma que os testes e2e rodam em série

**Acceptance criteria:**

- O `README.md` não cita MinIO nem descreve worker, storage ou fila como planejados
- Os comandos da seção do backend, executados na ordem em que aparecem, deixam a API respondendo em `http://localhost:3000`, o bucket criado e o worker em execução
- A tabela de serviços lista o storage na porta 8333
- Cada rota de vídeo listada no `README.md` existe em `openapi.json`, com o mesmo método, e nenhuma das 8 está ausente
- A fase 03 aparece como concluída no backend, sem sugerir que existem telas de vídeo no frontend

---

### SI-5 — Marcar as entregas da fase 03

**Description:** Atualiza a lista "Deliverables" da fase 03 com base em uma execução real das verificações. O lint falhava no fim da fase e foi corrigido depois, então o registro antigo não basta.

**Technical actions:**

1. Executar as cinco verificações listadas em "Full test suites" de `docs/phases/phase-03-videos/phase-03-videos.md`, com `db`, `mailpit` e `storage` em execução
2. Marcar os 14 itens `SI-03.1` a `SI-03.14`, conferindo cada um com o status em `docs/phases/phase-03-videos/progress.md`
3. Marcar cada uma das cinco verificações que passar. Se alguma falhar, deixar o item desmarcado e registrar a falha no `progress.md` desta task, sem corrigi-la aqui

**Tests:** _(empty — documentation only; the full suites are run as part of the step)_

**Dependencies:** SI-1, SI-2 e SI-3 — as verificações rodam sobre o estado final do código

**Acceptance criteria:**

- Os 14 itens de SI em `phase-03-videos.md` estão marcados, e todos constam como concluídos no `progress.md` da fase
- Cada verificação marcada terminou com código 0 nesta execução
- O diff de `phase-03-videos.md` contém só a troca de `[ ]` por `[x]`

---

## Technical Specifications

### API Contracts

O comportamento da API não muda. Muda o que `openapi.json` declara: hoje os DTOs de entrada saem com `properties: {}`, e passam a sair com os campos e limites abaixo, inferidos do `class-validator` pelo CLI plugin (per `nestjs-env-contract-docs/TD-01` e `openapi-docs-nestjs/TD-01`).

Só aparecem os endpoints com entrada incompleta no arquivo atual. Todos os corpos usam `Content-Type: application/json`. As respostas e os erros desses endpoints já estão completos em `openapi.json` e continuam iguais.

#### POST /auth/register (SI-3)

**Request body:** `RegisterDto`
- email: string, required — `format: email`
- password: string, required — `minLength: 8`, `maxLength: 128`

---

#### GET /auth/confirm-email (SI-3)

**Request query parameters:**
- token: string, required — hoje o arquivo traz `parameters: []`

---

#### POST /auth/resend-confirmation (SI-3)

**Request body:** `ResendConfirmationDto`
- email: string, required — `format: email`

---

#### POST /auth/login (SI-3)

**Request body:** `LoginDto`
- email: string, required — `format: email`
- password: string, required

---

#### POST /auth/refresh (SI-3)

**Request body:** `RefreshTokenDto`
- refresh_token: string, required

---

#### POST /auth/forgot-password (SI-3)

**Request body:** `ForgotPasswordDto`
- email: string, required — `format: email`

---

#### POST /auth/reset-password (SI-3)

**Request body:** `ResetPasswordDto`
- token: string, required
- new_password: string, required — `minLength: 8`, `maxLength: 128`

---

#### POST /videos (SI-3)

**Request body:** `InitiateUploadDto`
- filename: string, required — `minLength: 1`, `maxLength: 255`
- content_type: string, required — `enum: ["video/mp4", "video/webm"]`
- size_bytes: number, required — `minimum: 1`, `maximum: 10737418240`

---

#### POST /videos/{publicId}/upload/parts (SI-3)

**Request body:** `SignUploadPartsDto`
- part_numbers: array de number, required — `minItems: 1`, `uniqueItems: true`, cada item com `minimum: 1`

---

#### POST /videos/{publicId}/upload/complete (SI-3)

**Request body:** `CompleteUploadDto`
- parts: array de `CompletedPartDto`, required — `minItems: 1`

`CompletedPartDto` é um schema novo no arquivo:
- part_number: number, required — `minimum: 1`
- etag: string, required

---

#### Validation Rules — limites que o arquivo não declara

A API continua aplicando estas regras, mas o plugin não as leva para `openapi.json`. São limites conhecidos da versão 11.4.2 e não são corrigidos nesta task:

| Regra na API | O que `openapi.json` declara |
|--------------|------------------------------|
| `@ArrayMaxSize` em `part_numbers` e em `parts` | nenhum `maxItems` |
| `@IsInt` em `size_bytes`, `part_numbers` e `part_number` | `type: number`, e não `integer` |
| `@IsNotEmpty` em `password` (login), `token`, `refresh_token` e `etag` | nenhum `minLength` |

**Outras diferenças esperadas no arquivo:** `GET /` passa a declarar a resposta `200` como `string`, e os schemas que já usam `@ApiProperty` podem mudar só na ordem das chaves.

---

## Dependency Map

```
SI-1 (root)
├── SI-4 — depende de SI-1 e SI-2 (o README documenta o ambiente corrigido)
└── SI-5 — depende de SI-1, SI-2 e SI-3 (verificações sobre o código final)

SI-2 (root, independente)

SI-3 (root, independente)
```

Ordem linear de implementação: SI-1 → SI-2 → SI-3 → SI-4 → SI-5.

---

## Deliverables

- [ ] SI-1 — Corrigir o ambiente Docker do backend
- [ ] SI-2 — Executar os testes e2e em série
- [ ] SI-3 — Exportar o contrato com os DTOs de entrada completos
- [ ] SI-4 — Atualizar o README com a fase 03
- [ ] SI-5 — Marcar as entregas da fase 03

**Full test suites** (a partir de `nestjs-project/`, com `db`, `mailpit` e `storage` em execução):

- [ ] Backend tests pass (`docker compose exec nestjs-api npm test -- --runInBand`)
- [ ] E2E tests pass (`docker compose exec nestjs-api npm run test:e2e`)
- [ ] Type/compilation checks pass (`docker compose exec nestjs-api npx tsc --noEmit`)
- [ ] Lint passes (`docker compose exec nestjs-api npm run lint`)
- [ ] Project builds successfully (`docker compose exec nestjs-api npm run build`)
