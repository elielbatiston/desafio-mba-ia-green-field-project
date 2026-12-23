---
scope_type: ad-hoc
related_phases: [3]
status: decided
date: 2026-12-23
scope_description: "corrigir os erros de lint nos 9 arquivos de teste do nestjs-project"
---

# Technical Decisions — Lint dos testes do nestjs-project

_Subprojects in scope:_

- `nestjs-project/` — único subprojeto afetado. Recebe a convenção de tipos para mocks em testes unitários.
- `next-frontend/` — **sem decisão aberta neste documento.** Tem a própria configuração de ESLint e de testes.

---

## TD-01: Tipagem de mocks em testes unitários (`unbound-method`)

**Scope:** Backend

**Capability:** Transversal — covers: "Serviço de armazenamento de arquivos (vídeos e thumbnails)", "Serviço de processamento em segundo plano (filas)", "Upload de vídeos com suporte a arquivos de até 10GB sem impacto na performance", "Pré-cadastro automático do vídeo como rascunho ao iniciar o upload", "Processamento automático do vídeo após upload (extração de duração e metadados)", "Geração automática de thumbnail a partir de um frame do vídeo", "URL única por vídeo, sem conflito com outros vídeos", "Reprodução via streaming (sem necessidade de download completo)", "Download do vídeo pelo usuário"

**Context:** `src/auth/auth.service.spec.ts` tem 19 erros `@typescript-eslint/unbound-method`. Eles vêm de `expect(mock.metodo)` quando o mock é declarado como `jest.Mocked<Classe>`: o tipo preserva a declaração de método da classe, e a regra trata a leitura como método separado do objeto. A escolha vira padrão para os próximos testes unitários do backend. Esta TD é uma convenção de teste: apoia as capacidades listadas, mas não entrega nenhuma delas. Os 9 arquivos vêm das fases 01 a 03; a ligação com a fase 03 existe porque a pendência foi registrada no encerramento dela.

**Options:**

### Option A: Mocks com tipo explícito
- O mock é declarado com os métodos simulados como `jest.Mock` (por objeto literal ou por um tipo que mapeia os métodos usados), em vez de `jest.Mocked<Classe>`. Verificado com o ESLint do projeto: nas duas formas, `expect(mock.metodo)` passa na regra.
- **Pros:** Sem dependência nova e sem mudança no `eslint.config.mjs`. A regra continua valendo em todo o projeto. O tipo mostra quais métodos o teste simula.
- **Cons:** Exige mudar as declarações dos mocks existentes. O padrão depende de quem escreve o teste não voltar a usar `jest.Mocked<Classe>`.

### Option B: `eslint-plugin-jest` com `jest/unbound-method`
- Nos arquivos de teste, a regra original é desligada e entra `jest/unbound-method`, que a estende e aceita métodos passados a `expect()`. A versão 29.18.3 declara suporte a ESLint 9 e `@typescript-eslint` 8.
- **Pros:** Solução própria para o caso. Mantém `jest.Mocked<Classe>` e a proteção fora de `expect()`.
- **Cons:** Nova dependência de desenvolvimento e bloco extra na configuração do ESLint, para corrigir um único arquivo.

### Option C: Desligar `unbound-method` nos arquivos de teste
- Um bloco no `eslint.config.mjs` desliga a regra para os arquivos de teste.
- **Pros:** Menor mudança possível.
- **Cons:** Perde a detecção de métodos realmente separados do objeto nos testes.

**Recommendation:** **Option A (Mocks com tipo explícito)** — corrige a causa sem dependência nova nem exceção à regra, e as declarações desses mocks já precisam de revisão por causa dos `as any` do mesmo arquivo.

**Decision:** A (Mocks com tipo explícito)

---

## Decisions Summary

| ID | Scope | Decision | Recommendation | Choice |
|----|-------|----------|---------------|--------|
| TD-01 | Backend | Tipagem de mocks em testes unitários (`unbound-method`) | A (Mocks com tipo explícito) | A |
