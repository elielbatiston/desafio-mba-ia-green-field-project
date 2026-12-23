---
scope_type: ad-hoc
related_phases: [3]
status: decided
date: 2026-12-23
scope_description: "corrigir pendências de ambiente, contrato OpenAPI e documentação do nestjs-project: .env.example, openapi.json, README.md, test:e2e, depends_on do storage e Deliverables da fase 03"
---

# Technical Decisions — Ambiente, contrato OpenAPI e documentação do backend

_Subprojects in scope:_

- `nestjs-project/` — único subprojeto afetado. Recebe a mudança na forma de exportar o `openapi.json`.
- `next-frontend/` — **sem decisão aberta neste documento.** A sincronização do spec e dos tipos gerados fica para uma tarefa separada.

---

## TD-01: Como o openapi:export aplica o CLI plugin do @nestjs/swagger

**Scope:** Backend

**Capability:** Upload de vídeos com suporte a arquivos de até 10GB sem impacto na performance

**Context:** `openapi-docs-nestjs/TD-01` deixa os schemas dos DTOs por conta do CLI plugin do `@nestjs/swagger`, e `TD-02` exporta o contrato para `openapi.json`. O plugin só roda no `nest build`, mas o script `openapi:export` usa `ts-node`. Por isso os DTOs de entrada de vídeo e de autenticação saem sem propriedades, e `GET /auth/confirm-email` sai sem o parâmetro `token`. O teste do export também não percebe a falha, porque o Jest não aplica o plugin.

**Options:**

### Option A: Plugin no ts-node
- O script de export registra o `ts-node` com o transformer do plugin, lendo as opções do `nest-cli.json`. O teste executa o script como processo separado.
- **Pros:** Não gera arquivo e não usa `dist/`. As opções do plugin ficam em um só lugar. Verificado no container em 2026-12-23: todos os DTOs de entrada saíram preenchidos, em cerca de 7 segundos.
- **Cons:** O script precisa de um ponto de entrada que registre o `ts-node` antes de carregar a aplicação. O teste não pode chamar `exportSpec` direto, porque o `ts-jest` transpila arquivo por arquivo (`isolatedModules`) e o plugin depende do programa TypeScript completo.

### Option B: Export a partir do build
- Compila com o `nest build` para uma pasta de saída própria e exporta dali.
- **Pros:** Usa o mesmo caminho de compilação da produção.
- **Cons:** Exige uma configuração de build separada, porque a API e o worker compartilham `dist/` e o `deleteOutDir` apagaria a saída em uso. Compila o projeto inteiro a cada export.

### Option C: metadata.ts gerado
- Usa o `PluginMetadataGenerator` do Nest no lugar do stub `src/metadata.ts` e carrega o resultado no export.
- **Pros:** Funciona também dentro do Jest.
- **Cons:** Adiciona um arquivo gerado que precisa ser atualizado a cada mudança nos DTOs; se for esquecido, o contrato volta a ficar errado sem aviso.

**Recommendation:** **Option A (Plugin no ts-node)** — é a menor mudança que mantém `openapi-docs-nestjs/TD-01` e não deixa artefato novo para sincronizar. O custo fica no teste, que passa a executar o script em um processo separado.

**Decision:** A (Plugin no ts-node)
**Libraries:** @nestjs/swagger, ts-node

---

## Decisions Summary

| ID | Scope | Decision | Recommendation | Choice |
|----|-------|----------|---------------|--------|
| TD-01 | Backend | Como o openapi:export aplica o CLI plugin do @nestjs/swagger | A (Plugin no ts-node) | A |
