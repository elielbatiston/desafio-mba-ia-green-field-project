# CLAUDE.md

## Project Overview

StreamTube — a video sharing platform (YouTube-like). Users can upload, manage, and publish videos. Anonymous users can watch freely; social features (comments, subscriptions, likes) require authentication.

More info in the project overview: [docs/project-plan.md](docs/project-plan.md)

## Repository Structure

This is a monorepo with three main areas:

- `nestjs-project/` — Backend API and video worker (NestJS 11, TypeScript, Express). Contains modules for auth, users, channels, videos, video processing, storage, queue and mail.
- `next-frontend/` — Web app (Next.js 16, App Router). Contains the auth screens and the Route Handlers that proxy to the API; there are no video screens yet.
- `docs/` — Project documentation, architecture diagrams, and planning (`phases/`, `tasks/`, `decisions/`, `specs/`).

Each subproject has its own Docker Compose stack and its own `CLAUDE.md` with commands, environment and testing rules. Read it before working there.

## Architecture (C4 Container Diagram)

See `docs/diagrams/software-arch.mermaid` for the full diagram. Key containers:

- **Frontend** (Next.js) → the browser calls same-origin Route Handlers, which call the API via REST (BFF); it never calls the API directly
- **API** (Nest.js) → business rules, auth, reads/writes DB, publishes jobs to queue, sends emails. Video files never pass through it: it signs temporary URLs, and clients upload, stream and download directly from Object Storage
- **Video Worker** (FFmpeg) → separate process of `nestjs-project/`; consumes jobs from queue, processes videos, updates DB and storage
- **Database** (PostgreSQL) → users, channels, videos, comments, likes
- **Object Storage** (SeaweedFS, S3 API) → video files and thumbnails
- **Message Queue** (pg-boss, in its own schema of the same PostgreSQL) → video processing and expired-upload cleanup jobs
- **Email Service** (SMTP; Mailpit in development) → account confirmation and password recovery

## Videos

- **Upload:** the client sends the file straight to Object Storage through signed URLs; video files never pass through the API
- **Status:** a video is created as a draft, and its processing goes `uploading → processing → ready | failed`
- **Processing:** the video worker takes the job from the queue, extracts the metadata and generates the thumbnail
- **Access:** only the owner of a video can reach it

Details in [nestjs-project/CLAUDE.md → Videos](nestjs-project/CLAUDE.md#videos).

## Docker Networking

This project runs entirely in Docker containers. When configuring connections between services (database, cache, queue, etc.), **always use the Docker Compose service name** as the host — never `localhost` or `127.0.0.1`.

Inside a container, `localhost` refers to the container itself, not the host machine or other containers. Services communicate through the Docker Compose network using their service names (e.g., `db`, `nestjs-api`).

- **Correct:** `DB_HOST=db` (the Compose service name)
- **Wrong:** `DB_HOST=localhost`

This applies to all environment variables, configuration files, and code that references service hosts, with two exceptions:

- **URLs opened by the browser** use `localhost`, because the browser runs on the host: `STORAGE_PUBLIC_ENDPOINT=http://localhost:8333` signs the URLs sent to clients, while `STORAGE_ENDPOINT=http://storage:8333` is used between containers.
- **Between the two stacks** service names do not resolve: `next-frontend` reaches the API at `API_URL=http://host.docker.internal:3000`.

## Working Principles

- **Single Responsibility:** each module, service, and function should have a clear, focused responsibility. Re-evaluate adherence at every step — when a module starts owning logic or entities that are not its own (e.g., a service creating an entity from another domain), extract it immediately into the proper module instead of deferring to a later corrective task.
- **Type Safety:** Strict TypeScript usage across all layers.
- **Testing:** Strong emphasis on pyramid testing at all levels to ensure reliability and maintainability.
- **Code Quality:** Use ESLint and Prettier for consistent code style. Code reviews should focus on readability, maintainability, and adherence to best practices.
- **Documentation:** Comprehensive docs for architecture, setup, and troubleshooting in `docs/`.

## Definition of Done (Technical)

A change is only considered complete when **all** of the following pass:

1. The relevant test suite passes (unit + integration + e2e affected by the change).
2. The full test suite passes before finishing the task.
3. TypeScript compiles cleanly: `npx tsc --noEmit` exits with code 0. Compilation errors must never be left as debt for future tasks.
4. Lint passes: `npm run lint`.

If any of these fails, the task is not done — fix the underlying issue before declaring completion.


## Git Conventions

- **Main branch:** `main` — never commit directly to it
- Branches: `feature/*`, `bugfix/*`, `hotfix/*`, `docs/*`
- **Commits:** short, descriptive messages focused on the "why" of the change
- **Workflow:** Git Flow conventions. Two long-lived branches:
  - `main` — stable, production-ready code 
  - `dev` — integration branch; all feature/bugfix/hotfix branches start from `dev` and merge back into `dev`
  - When `dev` is stable, it is merged into `main`

## Testing Policy

Every change must be tested. During development, run only the tests related to the modified code. Before finishing, always run the full test suite to ensure nothing is broken.

## Scope Limits

- Work on **one feature, fix, or refactoring at a time** — do not mix scopes
- Do not include cosmetic changes (formatting, renaming) alongside functional changes
- If something out of scope comes up during work, note it as a separate task instead of acting on it
- Focus on the defined scope for each task to ensure clarity and maintainability of the codebase.
- If you identify a necessary change that is out of scope, create a new issue or task for it instead of including it in the current work.

## Agent Skill Usage

When working on any task (planning, implementing, debugging, refactoring, 
reviewing, etc.), decompose the request into its underlying subtasks and 
concerns, then identify which available skills match any of them and activate 
those skills.

## Library Documentation Lookup

Before implementing any feature, you MUST use the **context7** MCP tool to look up the relevant library APIs and official documentation.

Always:

- Check the installed library version in the project manifest
- Retrieve the corresponding documentation using context7
- Cross-reference APIs to avoid deprecated or incompatible patterns
- Follow the official documentation over training data

Skip documentation lookup only for trivial operations such as:

- Variable declarations
- Basic control flow
- Simple CRUD using established project patterns

If a library is involved and there is uncertainty, documentation lookup is mandatory.
If the documentation returned does not match the installed version, flag the discrepancy before proceeding.