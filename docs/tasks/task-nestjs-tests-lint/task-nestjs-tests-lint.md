---
kind: task
name: task-nestjs-tests-lint
test_specs_aware: true
sources_mtime:
  docs/tasks/task-nestjs-tests-lint/context.md: "2026-12-23T14:40:22-03:00"
  docs/decisions/technical-decisions-nestjs-tests-lint.md: "2026-12-23T14:39:48-03:00"
  docs/phases/phase-03-videos/context.md: "2026-12-23T10:36:18-03:00"
  .claude/skills/testing-guide-nestjs-project/SKILL.md: "2026-12-17T20:56:54-03:00"
---

# Task — Correção de lint nos testes do nestjs-project

## Objective

corrigir os erros de lint nos 9 arquivos de teste do nestjs-project

---

## Step Implementations

### SI-1 — Tipar os arquivos de apoio em `src/test/`

**Description:** Corrige na origem os erros causados pelos helpers de teste: `mailpit.ts` devolve `any` e gera os 16 erros e 2 avisos de `mail.service.integration-spec.ts`; `create-test-data-source.ts` usa o tipo `Function` (1 erro).

**Technical actions:**

1. Em `nestjs-project/src/test/mailpit.ts`, declarar interfaces só com os campos que os testes leem: mensagem da lista (`ID`, `Subject`, `From.Address`, `To[].Address`) e detalhe (`HTML`). O arquivo não está entre os 9, mas é a origem do erro — alteração autorizada na resolução de AMB-2 (`validation.md`): arquivos de apoio somente em `src/test/`.
2. Trocar os retornos de `getMailpitMessages` e `getMailpitMessage` e o cast de `res.json()` por essas interfaces, sem mudar URL, método ou valor devolvido.
3. Em `nestjs-project/src/test/create-test-data-source.ts`, tipar o parâmetro `entities` como `NonNullable<DataSourceOptions['entities']>` (tipo do próprio TypeORM) e remover o import de `EntitySchema`, que fica sem uso.

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `mailpit.ts` (via `MailService`) | Integration: real capture service (Mailpit) — suíte existente, sem alteração | `src/mail/mail.service.integration-spec.ts` |
| `create-test-data-source.ts` | Integration: DB contract — suíte existente que usa o helper, sem alteração | `src/channels/channels.service.integration-spec.ts` |

**Dependencies:** none

**Acceptance criteria:**

- `npx eslint` (sem `--fix`) em `src/test/mailpit.ts`, `src/test/create-test-data-source.ts` e `src/mail/mail.service.integration-spec.ts` retorna 0 erros e 0 avisos.
- `src/mail/mail.service.integration-spec.ts` mantém os 5 testes e as 14 asserções, todos passando.
- `npx tsc --noEmit` retorna código 0, o que cobre todos os arquivos que chamam `createTestDataSource`.

---

### SI-2 — Corrigir os testes de filtros e o import sem uso em `users`

**Description:** Resolve os três arquivos de correção pontual: os dois testes de filtro de exceção (7 e 2 erros) e o import sem uso em `users.service.integration-spec.ts` (1 erro).

**Technical actions:**

1. Em `nestjs-project/src/common/filters/domain-exception.filter.spec.ts` e `validation-exception.filter.spec.ts`, trocar `switchToRpc: () => ({}) as any` e `switchToWs: () => ({}) as any` por `() => ({})`. O objeto já termina em `as unknown as ArgumentsHost`, então o `as any` interno é desnecessário.
2. Em `domain-exception.filter.spec.ts`, trocar as 5 ocorrências de `message: expect.any(String)` por `message: expect.any(String) as string`.
3. Em `nestjs-project/src/users/users.service.integration-spec.ts`, remover o import de `TestingModule`.

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `DomainExceptionFilter` | Unit — suíte existente, só tipagem | `src/common/filters/domain-exception.filter.spec.ts` |
| `ValidationExceptionFilter` | Unit — suíte existente, só tipagem | `src/common/filters/validation-exception.filter.spec.ts` |
| `UsersService` | Integration: DB contract — suíte existente, só o import | `src/users/users.service.integration-spec.ts` |

**Dependencies:** none

**Acceptance criteria:**

- `npx eslint` (sem `--fix`) nos três arquivos retorna 0 erros e 0 avisos.
- Os três arquivos mantêm 6, 2 e 7 testes, com 12, 4 e 16 asserções, todos passando.

---

### SI-3 — Tipar os mocks de `channels.service.spec.ts`

**Description:** Elimina os 11 erros e 5 avisos que vêm de `makeManager` e `makeDataSource` devolverem `any`.

**Technical actions:**

1. Em `nestjs-project/src/channels/channels.service.spec.ts`, remover o retorno `any` de `makeManager` e deixar o tipo do objeto com `findOne`, `create` e `save` como `jest.Mock` ser inferido (mocks com tipo explícito, per `nestjs-tests-lint/TD-01`).
2. Tipar `makeDataSource` para receber `ReturnType<typeof makeManager>` e devolver `DataSource`, com `as unknown as` só na fronteira: o manager vira `EntityManager` dentro do callback de `transaction`, e o objeto final vira `DataSource`.

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `ChannelsService` | Unit: branch logic (mock repo) — suíte existente, só tipagem | `src/channels/channels.service.spec.ts` |

**Dependencies:** none

**Acceptance criteria:**

- `npx eslint` (sem `--fix`) no arquivo retorna 0 erros e 0 avisos.
- O arquivo mantém os 5 testes e as 11 asserções, todos passando.

---

### SI-4 — Tipar os mocks de `auth.service.spec.ts`

**Description:** Aplica `nestjs-tests-lint/TD-01` ao arquivo com mais problemas misturados (45 erros e 32 avisos, incluindo os 19 `unbound-method`).

**Technical actions:**

1. Em `nestjs-project/src/auth/auth.service.spec.ts`, criar no próprio arquivo factories de mock para `UsersService`, `MailService`, os dois repositórios de token e o query builder. Cada método é um `jest.fn<Retorno, [Args]>()` com o tipo do método real, mantendo os valores padrão atuais, como `mockResolvedValue(undefined)` (per `nestjs-tests-lint/TD-01`).
2. Usar essas factories nos `useValue` do módulo de `register` e de `buildTestModule()`, de modo que cada `describe` tenha acesso ao mock tipado que foi injetado.
3. Trocar as declarações `jest.Mocked<UsersService | MailService | Repository<...>>` por `ReturnType` da factory correspondente. É isso que remove os `unbound-method`: `jest.Mocked<Classe>` continua sendo apontado pela regra.
4. Trocar os `as any` de usuários e registros de token por `as User`, `as VerificationToken` e `as RefreshToken`, e remover o `as any` dos query builders, que passam a ter o tipo da factory.
5. Trocar `revoked_at: expect.any(Date)` por `revoked_at: expect.any(Date) as Date`.

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `AuthService` | Unit: branch logic (mock repo) + real lib with test config (`JwtModule`) — suíte existente, só tipagem | `src/auth/auth.service.spec.ts` |

**Dependencies:** none

**Acceptance criteria:**

- `npx eslint` (sem `--fix`) no arquivo retorna 0 erros e 0 avisos.
- O arquivo mantém os 27 testes e as 62 asserções, todos passando.
- `nestjs-project/package.json` e `nestjs-project/eslint.config.mjs` continuam sem alteração (sem dependência nova nem exceção à regra).

---

### SI-5 — Corrigir `auth.service.integration-spec.ts`

**Description:** Elimina os 7 erros e 1 aviso do teste de integração de autenticação e faz a consulta de tokens ativos filtrar de verdade.

**Technical actions:**

1. Em `nestjs-project/src/auth/auth.service.integration-spec.ts`, nas funções `captureConfirmationToken` e `capturePasswordResetToken`, trocar `(authService as any).mailService` por `authService as unknown as { mailService: MailService }` com desestruturação, mesmo padrão já usado em `test/videos.e2e-spec.ts`.
2. Nas mesmas funções, trocar o callback `async` sem `await` por um que chama `resolve(token)` e devolve `Promise.resolve()`, com os parâmetros inferidos do `spyOn`.
3. No teste "throws TokenExpiredException for an expired token" de confirmação, remover a variável `userId`, que não é usada, mantendo a chamada a `register`.
4. Trocar `findBy({ family, revoked_at: null } as any)` por `findBy({ family, revoked_at: IsNull() })`, a forma do TypeORM para filtrar nulos e a mesma que `auth.service.ts` usa. É a única mudança com efeito na execução: a asserção passa a contar só os tokens ativos. Se o teste falhar depois disso, parar e reportar, sem ajustar a asserção.

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `AuthService` | Integration: DB contract + real capture service (Mailpit) — suíte existente | `src/auth/auth.service.integration-spec.ts` |

**Dependencies:** none

**Acceptance criteria:**

- `npx eslint` (sem `--fix`) no arquivo retorna 0 erros e 0 avisos.
- O arquivo mantém os 25 testes e as 59 asserções, todos passando.
- Reusar um refresh token dentro do período de tolerância deixa ao menos um token da família com `revoked_at` nulo no banco.

---

### SI-6 — Tipar as respostas em `auth.e2e-spec.ts`

**Description:** Elimina os 48 erros do teste e2e de autenticação, quase todos por ler `res.body` sem tipo.

**Technical actions:**

1. Em `nestjs-project/test/auth.e2e-spec.ts`, declarar a interface `ResponseBody` com os campos lidos (`id`, `email`, `sub`, `access_token`, `refresh_token`, `error`) e o helper `bodyOf(res)`, no mesmo formato de `test/videos.e2e-spec.ts`.
2. Trocar os acessos `res.body.x` e `loginRes.body.x` por `bodyOf(...).x`, sem mudar os valores esperados.
3. Em `captureConfirmationToken` e `capturePasswordResetToken`, trocar `(authService as any).mailService` por `as unknown as { mailService: MailService }` e o callback `async` sem `await` por um que devolve `Promise.resolve()`.

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| Endpoints `/auth/*` | E2E — suíte existente, só tipagem | `test/auth.e2e-spec.ts` |

**Dependencies:** none

**Acceptance criteria:**

- `npx eslint` (sem `--fix`) no arquivo retorna 0 erros e 0 avisos.
- O arquivo mantém os 45 testes e as 92 asserções, todos passando.

---

## Dependency Map

```
SI-1 (root, independent)
SI-2 (root, independent)
SI-3 (root, independent)
SI-4 (root, independent)
SI-5 (root, independent)
SI-6 (root, independent)
```

---

## Deliverables

- [ ] SI-1 — Tipar os arquivos de apoio em `src/test/`
- [ ] SI-2 — Corrigir os testes de filtros e o import sem uso em `users`
- [ ] SI-3 — Tipar os mocks de `channels.service.spec.ts`
- [ ] SI-4 — Tipar os mocks de `auth.service.spec.ts`
- [ ] SI-5 — Corrigir `auth.service.integration-spec.ts`
- [ ] SI-6 — Tipar as respostas em `auth.e2e-spec.ts`

**Lint** (a partir de `nestjs-project/`; meta definida em AMB-1: zerar erros **e avisos**, partindo de 138 erros e 40 avisos):

- [ ] Zero erros e zero avisos (`docker compose exec nestjs-api npx eslint "{src,apps,libs,test}/**/*.ts" --max-warnings 0`)
- [ ] `docker compose exec nestjs-api npm run lint` termina com código 0
- [ ] Nenhum `eslint-disable` novo, e `eslint.config.mjs` e `package.json` sem alteração
- [ ] Só mudaram os 9 arquivos do escopo e `src/test/mailpit.ts` (limite definido em AMB-2)

**Full test suites** (a partir de `nestjs-project/`):

- [ ] Backend tests pass (`docker compose exec nestjs-api npm test -- --runInBand`)
- [ ] E2E tests pass (`docker compose exec nestjs-api npm run test:e2e -- --runInBand`)
- [ ] Type/compilation checks pass (`docker compose exec nestjs-api npx tsc --noEmit`)
