---
kind: phase
name: phase-03-videos
status: clean
issue_count: 0
sources_mtime:
  docs/phases/phase-03-videos/context.md: "2026-12-23T09:01:56-03:00"
  docs/decisions/technical-decisions-phase-03-videos.md: "2026-12-23T09:01:14-03:00"
issues:
  - id: IC-1
    status: resolved
    summary: "Rate-limit reach: auth/TD-08 says AuthModule only, slice doc says global"
    resolved_by: phase-02-auth/TD-08
  - id: AMB-1
    status: resolved
    summary: "Who may stream and download a video before Phase 04 publication exists"
    resolved_by: phase-03-videos/TD-06
  - id: AMB-2
    status: resolved
    summary: "'metadados' does not list which fields are extracted besides duration"
    resolved_by: phase-03-videos/TD-04
  - id: OQ-1
    status: resolved
    summary: "phase-03-videos/TD-01 pending — Object Storage Server for the Docker Environment"
    resolved_by: phase-03-videos/TD-01
  - id: OQ-2
    status: resolved
    summary: "phase-03-videos/TD-02 pending — Upload Protocol for Files up to 10GB"
    resolved_by: phase-03-videos/TD-02
  - id: OQ-3
    status: resolved
    summary: "phase-03-videos/TD-03 pending — Background Job Queue"
    resolved_by: phase-03-videos/TD-03
  - id: OQ-4
    status: resolved
    summary: "phase-03-videos/TD-04 pending — Video Worker Topology"
    resolved_by: phase-03-videos/TD-04
  - id: OQ-5
    status: resolved
    summary: "phase-03-videos/TD-05 pending — Video State Model"
    resolved_by: phase-03-videos/TD-05
  - id: OQ-6
    status: resolved
    summary: "phase-03-videos/TD-06 pending — Playback and Download Delivery"
    resolved_by: phase-03-videos/TD-06
  - id: OQ-7
    status: resolved
    summary: "phase-03-videos/TD-07 pending — Public Video Identifier"
    resolved_by: phase-03-videos/TD-07
  - id: AMB-3
    status: resolved
    summary: "TD-06 restricts input formats but does not list the accepted ones"
    resolved_by: phase-03-videos/TD-06
  - id: AMB-4
    status: resolved
    summary: "Abandoned uploads: no limit for resuming, nor what happens to the draft"
    resolved_by: phase-03-videos/TD-02
---

# phase-03-videos — Validation

## Findings

### Inconsistencies

_None._

### Ambiguities

_None._

### Missing Decisions

_None._

### Dependency Gaps

_None._

### Inherited Constraint Conflicts

_None._

### Unresolved Open Questions

_None._

### UI Coverage Gaps

_None._

## Resolved Issues

- **IC-1** _(resolved_by phase-02-auth/TD-08)_ — Rate-limit reach: auth/TD-08 says AuthModule only, slice doc says global. The global guard stays and video endpoints get their own limits; recorded as a revision of TD-08 and of phase-03-videos/TD-02.
- **AMB-1** _(resolved_by phase-03-videos/TD-06)_ — Who may stream and download a video before Phase 04 publication exists. Only the authenticated owner streams and downloads in phase 03; phase 04 opens access on publication. Recorded as a revision of TD-06.
- **AMB-2** _(resolved_by phase-03-videos/TD-04)_ — 'metadados' does not list which fields are extracted besides duration. Duration, width, height, video codec, audio codec, container and file size. Recorded as a revision of TD-04.
- **OQ-1** _(resolved_by phase-03-videos/TD-01)_ — phase-03-videos/TD-01 pending — Object Storage Server for the Docker Environment. Decided A (SeaweedFS). MinIO was chosen first and dropped when its official image proved no longer publicly available.
- **OQ-2** _(resolved_by phase-03-videos/TD-02)_ — phase-03-videos/TD-02 pending — Upload Protocol for Files up to 10GB.
- **OQ-3** _(resolved_by phase-03-videos/TD-03)_ — phase-03-videos/TD-03 pending — Background Job Queue.
- **OQ-4** _(resolved_by phase-03-videos/TD-04)_ — phase-03-videos/TD-04 pending — Video Worker Topology.
- **OQ-5** _(resolved_by phase-03-videos/TD-05)_ — phase-03-videos/TD-05 pending — Video State Model.
- **OQ-6** _(resolved_by phase-03-videos/TD-06)_ — phase-03-videos/TD-06 pending — Playback and Download Delivery.
- **OQ-7** _(resolved_by phase-03-videos/TD-07)_ — phase-03-videos/TD-07 pending — Public Video Identifier.
- **AMB-3** _(resolved_by phase-03-videos/TD-06)_ — TD-06 restricts input formats but does not list the accepted ones. MP4 with H.264 and AAC, plus WebM with VP8, VP9 or AV1 and Opus or Vorbis. Recorded as a revision of TD-06.
- **AMB-4** _(resolved_by phase-03-videos/TD-02)_ — Abandoned uploads: no limit for resuming, nor what happens to the draft. Resumable for 24 hours, then the stored parts and the draft are removed. Recorded as a revision of TD-02.
