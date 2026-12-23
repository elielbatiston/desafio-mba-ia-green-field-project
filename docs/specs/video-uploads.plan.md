---
subproject: backend
runner: jest+supertest
scope: phase-03-videos
si: SI-03.8
target_file: nestjs-project/test/video-uploads.e2e-spec.ts
---

# Video Uploads Endpoints Test Plan

## Application Overview

Handshake de upload de vídeos: cria o rascunho, assina e lista as partes, conclui e cancela o upload multipart. Os bytes do vídeo vão do cliente direto para o storage; a API só coordena. Todas as rotas exigem autenticação e, exceto `POST /videos`, só atendem o dono do vídeo.

## Test Scenarios

### 1. Início do Upload

**Setup:** antes de compilar o módulo, apontar `STORAGE_PUBLIC_ENDPOINT` para o valor de `STORAGE_ENDPOINT` (o endpoint público não é alcançável de dentro do container); bootstrap do `AppModule` com os mesmos pipes e filtros globais de `main.ts`; bucket criado pelo setup do storage. `beforeEach`: `cleanAllTables`, limpar o `ThrottlerStorage` e autenticar um usuário confirmado

#### 1.1. creates-draft-and-starts-upload

**Covers AC:** #1
**Source:** auto
**Last sync:** 2026-12-23T12:58:17Z

**Steps:**
  1. POST /videos com `{ filename: "aula.mp4", content_type: "video/mp4", size_bytes: 1024 }`
    - expect: status `201`
    - expect: `public_id` casa com `/^[A-Za-z0-9_-]{11}$/`
    - expect: `processing_status` é `"uploading"` e `publication_status` é `"draft"`
    - expect: `part_size_bytes` é `67108864`, `part_count` é `1` e `upload_expires_at` é uma data ISO 8601 futura
    - expect: o corpo não contém `id`, `storage_key` nem `upload_id`
    - expect: existe uma linha em `videos` com esse `public_id`, no canal do usuário autenticado

#### 1.2. rejects-file-larger-than-10gb

**Covers AC:** #2
**Source:** auto
**Last sync:** 2026-12-23T12:58:17Z

**Steps:**
  1. POST /videos com `content_type: "video/mp4"` e `size_bytes: 10737418241`
    - expect: status `400` com `error: "VALIDATION_ERROR"`
    - expect: a tabela `videos` continua vazia

#### 1.3. rejects-unsupported-content-type

**Covers AC:** #2
**Source:** auto
**Last sync:** 2026-12-23T12:58:17Z

**Steps:**
  1. POST /videos com `content_type: "video/quicktime"` e `size_bytes: 1024`
    - expect: status `400` com `error: "VALIDATION_ERROR"`
    - expect: a tabela `videos` continua vazia

### 2. Assinatura de Partes

**Setup:** o mesmo do grupo 1, mais um upload iniciado por `POST /videos`

#### 2.1. rejects-more-than-100-part-numbers

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-23T12:58:17Z

**Steps:**
  1. POST /videos/{publicId}/upload/parts com `part_numbers` de 1 a 101, sem repetição
    - expect: status `400` com `error: "VALIDATION_ERROR"`

### 3. Conclusão do Upload

**Setup:** o mesmo do grupo 1, mais um upload iniciado por `POST /videos` com `size_bytes: 1024`. O container `video-worker` pode estar em execução e consumir o job, então nenhuma verificação no banco depende de o vídeo permanecer em `processing`

#### 3.1. completes-upload-and-starts-processing

**Covers AC:** #4
**Source:** auto
**Last sync:** 2026-12-23T12:58:17Z

**Steps:**
  1. POST /videos/{publicId}/upload/parts com `{ part_numbers: [1] }`
    - expect: status `200` com uma URL para a parte 1
  2. PUT na URL assinada com um corpo de 1024 bytes
    - expect: status `200` com o cabeçalho `ETag`
  3. GET /videos/{publicId}/upload/parts
    - expect: status `200` com a parte 1, o mesmo `etag` e `size_bytes: 1024`
  4. POST /videos/{publicId}/upload/complete com a parte 1 e o seu `etag`
    - expect: status `202` com o mesmo `public_id` e `processing_status: "processing"`
    - expect: no banco, `processing_status` não é mais `uploading` e `upload_id` é nulo

#### 3.2. rejects-empty-parts-list

**Covers AC:** #9
**Source:** auto
**Last sync:** 2026-12-23T13:02:04Z

**Steps:**
  1. POST /videos/{publicId}/upload/complete com `{ parts: [] }`
    - expect: status `400` com `error: "VALIDATION_ERROR"`
    - expect: no banco, o vídeo continua em `uploading` e `upload_id` continua preenchido

### 4. Cancelamento do Upload

**Setup:** o mesmo do grupo 1, mais um upload iniciado por `POST /videos`

#### 4.1. cancels-upload-and-returns-404-on-repeat

**Covers AC:** #5
**Source:** auto
**Last sync:** 2026-12-23T12:58:17Z

**Steps:**
  1. DELETE /videos/{publicId}/upload
    - expect: status `204` sem corpo
    - expect: a linha do vídeo não existe mais no banco
  2. DELETE /videos/{publicId}/upload de novo
    - expect: status `404` com `error: "VIDEO_NOT_FOUND"`

### 5. Controle de Acesso

**Setup:** o mesmo do grupo 1, mais um segundo usuário confirmado e autenticado e um upload iniciado pelo primeiro. Os corpos enviados são válidos, para a validação não responder antes da checagem de dono

#### 5.1. hides-video-from-non-owner

**Covers AC:** #6
**Source:** auto
**Last sync:** 2026-12-23T12:58:17Z

**Steps:**
  1. Como o segundo usuário, chamar com o `publicId` do primeiro: POST /videos/{publicId}/upload/parts, GET /videos/{publicId}/upload/parts, POST /videos/{publicId}/upload/complete e DELETE /videos/{publicId}/upload
    - expect: cada chamada retorna `404` com `error: "VIDEO_NOT_FOUND"`
  2. Repetir as quatro chamadas com um `publicId` bem formado que não existe
    - expect: status e corpo idênticos aos da chamada correspondente do passo 1
  3. Consultar o vídeo do primeiro usuário no banco
    - expect: a linha existe e continua em `uploading`

#### 5.2. rejects-requests-without-token

**Covers AC:** #7
**Source:** auto
**Last sync:** 2026-12-23T12:58:17Z

**Steps:**
  1. Sem o cabeçalho `Authorization`, chamar as cinco rotas de upload: POST /videos, POST e GET /videos/{publicId}/upload/parts, POST /videos/{publicId}/upload/complete e DELETE /videos/{publicId}/upload
    - expect: cada chamada retorna `401`

### 6. Limite de Requisições

**Setup:** o mesmo do grupo 1, mais um segundo usuário confirmado e autenticado. Todas as chamadas saem do mesmo IP

#### 6.1. limits-requests-per-user-not-per-ip

**Covers AC:** #8
**Source:** auto
**Last sync:** 2026-12-23T12:58:17Z

**Steps:**
  1. Como o primeiro usuário, fazer 10 chamadas válidas a POST /videos
    - expect: todas retornam `201`
  2. Como o primeiro usuário, fazer a 11ª chamada no mesmo minuto
    - expect: status `429`
  3. Como o segundo usuário, fazer uma chamada válida a POST /videos
    - expect: status `201`
