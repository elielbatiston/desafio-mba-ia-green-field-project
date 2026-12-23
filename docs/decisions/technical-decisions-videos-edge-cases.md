---
scope_type: ad-hoc
related_phases: [3]
status: decided
date: 2026-12-23
scope_description: "corrigir casos de borda de upload, processamento e download de vídeos no nestjs-project"
---

# Technical Decisions — Casos de borda de vídeos

_Subprojects in scope:_

- `nestjs-project/` — único subprojeto afetado. Recebe a regra do número máximo de partes aceito na conclusão do upload.
- `next-frontend/` — **sem decisão aberta neste documento.** Ainda não consome os endpoints de vídeo.

---

## TD-01: Número máximo de partes na conclusão do upload

**Scope:** Backend

**Capability:** Upload de vídeos com suporte a arquivos de até 10GB sem impacto na performance

**Context:** A conclusão do upload aceita até 10.000 partes (`MAX_COMPLETED_PARTS`), o máximo do protocolo S3, mas o corpo JSON da requisição é limitado a 100 kB por padrão. Uma lista perto do máximo é recusada por tamanho antes de chegar à validação, então o contrato promete algo que a API não cumpre. Com arquivos de até 10GB em partes de 64 MiB (`phase-03-videos/TD-02`), um upload usa no máximo 160 partes.

**Options:**

### Option A: Limite derivado do tamanho do arquivo
- O máximo passa a ser o tamanho máximo do arquivo dividido pelo tamanho da parte, arredondado para cima: 160 hoje. Acima disso, a resposta é o erro 400 de validação.
- **Pros:** O contrato passa a refletir o que um upload pode usar. A lista fica muito abaixo dos 100 kB. O limite acompanha as constantes de que depende.
- **Cons:** Se o tamanho da parte aumentar, uploads já iniciados com partes menores podem passar do novo máximo durante a janela de 24 horas.

### Option B: Aumentar o limite do corpo na rota de conclusão
- Mantém 10.000 partes e aceita um corpo de cerca de 1 MB só nessa rota.
- **Pros:** Não muda o contrato. Comporta qualquer divisão permitida pelo S3.
- **Cons:** Exige configurar o parser por rota e aceita requisições maiores, para um volume que nenhum upload atual alcança.

**Recommendation:** **Option A (Limite derivado do tamanho do arquivo)** — remove a contradição sem configuração nova, e nenhum upload válido perde funcionalidade, porque o tamanho da parte é definido pela API.

**Decision:** A (Limite derivado do tamanho do arquivo)

---

## Decisions Summary

| ID | Scope | Decision | Recommendation | Choice |
|----|-------|----------|---------------|--------|
| TD-01 | Backend | Número máximo de partes na conclusão do upload | A (Limite derivado do tamanho do arquivo) | A |
