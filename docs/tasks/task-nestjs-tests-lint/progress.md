# task-nestjs-tests-lint — Progress

**Status:** in_progress
**SIs:** 6/6 completed

### SI-1 — Tipar os arquivos de apoio em `src/test/`
- **Status:** completed
- **Tests:** 8 passing
- **Observations:** none

### SI-2 — Corrigir os testes de filtros e o import sem uso em `users`
- **Status:** completed
- **Tests:** 15 passing
- **Observations:**
  - A execução do Jest emite um DeprecationWarning do pg (`client.query()` chamado com o client já executando uma query; removido no pg@9). Fora do escopo desta task; não falha nenhum teste.
  - Após revisão (/simplify), os 5 `expect.any(String) as string` do plano viraram a constante `anyString` em `domain-exception.filter.spec.ts`; as asserções continuam as mesmas.

### SI-3 — Tipar os mocks de `channels.service.spec.ts`
- **Status:** completed
- **Tests:** 5 passing
- **Observations:** none

### SI-4 — Tipar os mocks de `auth.service.spec.ts`
- **Status:** completed
- **Tests:** 27 passing
- **Observations:**
  - Alguns mocks não copiam o tipo real à risca: `UsersService.save` e `execute` retornam `| undefined` para manter o valor padrão `undefined`; `createQueryBuilder` retorna o mock do query builder; `repository.save` é `[T] => Promise<T>` (o método real é genérico).

### SI-5 — Corrigir `auth.service.integration-spec.ts`
- **Status:** completed
- **Tests:** 25 passing
- **Observations:** none

### SI-6 — Tipar as respostas em `auth.e2e-spec.ts`
- **Status:** completed
- **Tests:** 45 passing
- **Observations:** none
