---
subproject: backend
runner: jest+supertest
scope: phase-03-videos
si: SI-03.14
target_file: nestjs-project/test/videos.e2e-spec.ts
---

# Videos Endpoints Test Plan

## Application Overview

Consulta do estado e dos metadados de um vídeo e emissão das URLs temporárias de reprodução e download. O frontend usa estas rotas para acompanhar o processamento e reproduzir ou baixar o vídeo. Nesta fase todo vídeo é rascunho, então só o dono tem acesso.

## Test Scenarios

### 1. Consulta do Vídeo

**Setup:** bootstrap do `AppModule` com os mesmos pipes e filtros globais de `main.ts`. `beforeEach`: `cleanAllTables`, limpar o `ThrottlerStorage`, autenticar um usuário confirmado e gravar o vídeo do cenário direto pelo repositório, no canal desse usuário. O processamento não roda aqui; ele é coberto em SI-03.11

#### 1.1. returns-ready-video-with-metadata

**Covers AC:** #1
**Source:** auto
**Last sync:** 2026-12-23T12:58:17Z

**Steps:**
  1. Gravar um vídeo `ready` com duração, dimensões, codecs, contêiner e `thumbnail_key` preenchidos
  2. GET /videos/{publicId}
    - expect: status `200` com `processing_status: "ready"` e `failure_reason: null`
    - expect: `duration_seconds`, `width`, `height`, `video_codec`, `audio_codec` e `container` iguais aos valores gravados
    - expect: `size_bytes` é um número, e não uma string
    - expect: `thumbnail_url` é uma URL absoluta
    - expect: o corpo não contém `id`, `storage_key` nem `upload_id`

#### 1.2. returns-processing-video-with-null-metadata

**Covers AC:** #2
**Source:** auto
**Last sync:** 2026-12-23T12:58:17Z

**Steps:**
  1. Gravar um vídeo `processing`, sem metadados
  2. GET /videos/{publicId}
    - expect: status `200` com `processing_status: "processing"`
    - expect: `duration_seconds`, `width`, `height`, `video_codec`, `audio_codec`, `container` e `thumbnail_url` presentes no corpo com valor `null`

#### 1.3. returns-failed-video-with-reason

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-23T12:58:17Z

**Steps:**
  1. Gravar um vídeo `failed` com `failure_reason = UNSUPPORTED_FORMAT`
  2. GET /videos/{publicId}
    - expect: status `200` com `processing_status: "failed"` e `failure_reason: "UNSUPPORTED_FORMAT"`

### 2. Reprodução e Download

**Setup:** o mesmo do grupo 1. A leitura do arquivo pelas URLs assinadas é coberta em SI-03.13; aqui só o contrato HTTP é verificado

#### 2.1. returns-playback-url-for-ready-video

**Covers AC:** #4
**Source:** auto
**Last sync:** 2026-12-23T12:58:17Z

**Steps:**
  1. Gravar um vídeo `ready`
  2. GET /videos/{publicId}/playback
    - expect: status `200`
    - expect: `url` é uma URL absoluta
    - expect: `expires_at` é uma data ISO 8601 cerca de 6 horas à frente

#### 2.2. returns-download-url-for-ready-video

**Covers AC:** #4
**Source:** auto
**Last sync:** 2026-12-23T12:58:17Z

**Steps:**
  1. Gravar um vídeo `ready`
  2. GET /videos/{publicId}/download
    - expect: status `200`
    - expect: `url` é uma URL absoluta
    - expect: `expires_at` é uma data ISO 8601 cerca de 1 hora à frente

#### 2.3. rejects-playback-while-processing

**Covers AC:** #5
**Source:** auto
**Last sync:** 2026-12-23T12:58:17Z

**Steps:**
  1. Gravar um vídeo `processing`
  2. GET /videos/{publicId}/playback
    - expect: status `409` com `error: "VIDEO_NOT_READY"`
    - expect: o corpo não contém `url`

### 3. Controle de Acesso

**Setup:** o mesmo do grupo 1, com um vídeo `ready` do primeiro usuário e um segundo usuário confirmado e autenticado

#### 3.1. rejects-requests-without-token

**Covers AC:** #6
**Source:** auto
**Last sync:** 2026-12-23T12:58:17Z

**Steps:**
  1. Sem o cabeçalho `Authorization`, chamar GET /videos/{publicId}, GET /videos/{publicId}/playback e GET /videos/{publicId}/download
    - expect: cada chamada retorna `401`

#### 3.2. hides-video-from-non-owner

**Covers AC:** #6
**Source:** auto
**Last sync:** 2026-12-23T12:58:17Z

**Steps:**
  1. Como o segundo usuário, chamar as mesmas três rotas com o `publicId` do primeiro
    - expect: cada chamada retorna `404` com `error: "VIDEO_NOT_FOUND"`
