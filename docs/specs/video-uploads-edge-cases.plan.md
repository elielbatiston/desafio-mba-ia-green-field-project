---
subproject: backend
runner: jest+supertest
scope: task-videos-edge-cases
si: SI-3
target_file: nestjs-project/test/video-uploads-edge-cases.e2e-spec.ts
---

# Video Uploads Edge Cases Endpoints Test Plan

## Application Overview

Casos de borda da retomada e da conclusão de um upload multipart: o número máximo de partes aceito na conclusão e a listagem de partes quando o upload não está mais aberto no storage. O fluxo normal de upload, o controle de acesso e o limite de requisições estão em `docs/specs/video-uploads.plan.md`.

## Test Scenarios

### 1. Limite de Partes na Conclusão

**Setup:** antes de compilar o módulo, apontar `STORAGE_PUBLIC_ENDPOINT` para o valor de `STORAGE_ENDPOINT` (o endpoint público não é alcançável de dentro do container); bootstrap do `AppModule` com os mesmos pipes e filtros globais de `main.ts`; bucket criado pelo setup do storage. `beforeEach`: `cleanAllTables`, limpar o `ThrottlerStorage`, autenticar um usuário confirmado e iniciar um upload por `POST /videos` com `{ filename: "aula.mp4", content_type: "video/mp4", size_bytes: 1024 }`

#### 1.1. rejects-more-parts-than-the-largest-file-has

**Covers AC:** #1
**Source:** auto
**Last sync:** 2026-12-23T20:41:03Z

**Steps:**
  1. POST /videos/{publicId}/upload/complete com 161 partes bem formadas, `part_number` de 1 a 161 e um `etag` não vazio em cada uma
    - expect: status `400` com `error: "VALIDATION_ERROR"`
    - expect: no banco, o vídeo continua em `uploading` e `upload_id` continua preenchido

#### 1.2. accepts-as-many-parts-as-the-largest-file-has

**Covers AC:** #2
**Source:** auto
**Last sync:** 2026-12-23T20:41:03Z

**Steps:**
  1. Sem enviar nenhuma parte ao storage, POST /videos/{publicId}/upload/complete com 160 partes bem formadas, `part_number` de 1 a 160 e um `etag` não vazio em cada uma
    - expect: status `422` com `error: "INVALID_UPLOAD_PARTS"`, o que mostra que a lista passou pela validação do corpo
    - expect: no banco, o vídeo continua em `uploading`

### 2. Listagem de Partes

**Setup:** o mesmo do grupo 1. Os estados que a API não produz sozinha são montados com o `StorageService` da aplicação, usando `storage_key` e `upload_id` lidos do banco (`upload_id` não vem no select padrão). O container `video-worker` pode estar em execução e consumir o job, então nenhuma verificação no banco depende de o vídeo permanecer em `processing`

#### 2.1. reports-open-upload-as-not-assembled

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-23T20:41:03Z

**Steps:**
  1. GET /videos/{publicId}/upload/parts antes de enviar qualquer parte
    - expect: status `200` com `parts: []` e `file_assembled: false`
  2. Assinar a parte 1 por POST /videos/{publicId}/upload/parts, enviar 1024 bytes à URL assinada e repetir GET /videos/{publicId}/upload/parts
    - expect: status `200` com a parte 1 em `parts` e `file_assembled: false`

#### 2.2. resumes-completion-when-file-is-already-assembled

**Covers AC:** #4
**Source:** auto
**Last sync:** 2026-12-23T20:41:03Z

**Steps:**
  1. Assinar a parte 1, enviar 1024 bytes à URL assinada e guardar o `etag` devolvido
    - expect: o envio retorna `200`
  2. Montar o arquivo direto no storage com `StorageService.completeMultipartUpload`, sem passar pela API, e chamar GET /videos/{publicId}/upload/parts
    - expect: status `200` com `parts: []` e `file_assembled: true`
    - expect: `part_size_bytes` é `67108864`, `part_count` é `1` e `upload_expires_at` é uma data ISO 8601 futura
    - expect: no banco, o vídeo continua em `uploading`
  3. POST /videos/{publicId}/upload/complete com a parte 1 e o seu `etag`
    - expect: status `202` com o mesmo `public_id` e `processing_status: "processing"`
    - expect: no banco, `processing_status` não é mais `uploading` e `upload_id` é nulo

#### 2.3. reports-missing-upload-as-not-in-progress

**Covers AC:** #5
**Source:** auto
**Last sync:** 2026-12-23T20:41:03Z

**Steps:**
  1. Descartar o upload direto no storage com `StorageService.abortMultipartUpload`, sem passar pela API, e chamar GET /videos/{publicId}/upload/parts
    - expect: status `409` com `error: "UPLOAD_NOT_IN_PROGRESS"`
    - expect: no banco, o vídeo continua em `uploading`
