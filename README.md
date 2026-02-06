# Connected Worker Platform (R1 Thin Slice)

This repo contains:
- Execution-ready implementation plan (`implementation_plan.md`)
- Build-spec artifacts (`docs/spec/*`, `docs/backlog/*`, `openapi/*`)
- Progress tracker with dependencies (`docs/backlog/r1_dependency_checklist.md`)
- Bun + Express + Prisma implementation of the R1 thin slice:
  - Scan context
  - Scan context resolution from asset QR/code value
  - Work instruction retrieval
  - Part 11-style e-signature capture
  - Audit event query
  - Issue creation, assignment, and status lifecycle
  - Forms and checklist submission
  - Factory feed posts (announcements/call-for-help)
- Bun + React + Vite frontend thin slice in `web/` (shadcn/ui):
  - Login with lockout/rate-limit error handling
  - Scan context and issue creation/management
  - Camera QR/code scanning path with manual fallback
  - Offline queue + sync for issue/form submissions + issue status/feed writes
  - Checklist execution and submission in scan context
  - Instruction detail + signature re-auth modal
  - Supervisor audit filtering + CSV export
  - Factory feed stream and post composer
  - Post-R1 skills matrix core APIs (backend-first)
  - Post-R1 MES Control Deck (KPI filters/auto-refresh + dispatch controls)
  - MES line tablet mode (`/mes/tablet`) for touch-first execution workflows
  - MES planner grid mode (`/mes/planner`) for time-grid resequencing and schedule edits
  - R2.5 MES execution APIs (work orders, OEE inputs, quality, traceability, dispatch, integration reconciliation)
  - Planner role with plan-only MES access (`mes:plan`) for work order create/schedule
  - R2.7 scheduling + exception hardening (priority/due/duration scheduling metadata, conflict/late signals, exception inbox lifecycle)
  - R2.7 planner changeover workflows (standard work templates + setup-loss tracking)
  - R2.7 planner maintenance workflows (maintenance windows + PM lockouts that block scheduling)

## Prerequisites
- Bun `>=1.3`
- Docker + Docker Compose

## Quick Start (Bun)
1. Install dependencies:

```bash
bun install
```

2. Start local dependencies:

```bash
docker compose up -d postgres redis minio
```

3. Configure environment:

```bash
cp .env.example .env
```

4. Run migrations and generate client:

```bash
bunx prisma migrate dev --name init
```

5. Seed pilot data:

```bash
bun run db:seed
```

6. Start API:

```bash
bun run dev
```

7. (Optional for queue processing) Start notification worker:

```bash
bun run worker:notifications
```

API base URL: `http://localhost:3000/api/v1`

Auth flow:
- Obtain tokens with `POST /api/v1/auth/login`.
- Use access token on protected routes.
- Rotate with `POST /api/v1/auth/refresh`.
- Login and signature re-auth are rate-limited and lock temporarily after repeated failures.

Auth header format for protected routes:

```text
Authorization: Bearer <access-token-jwt>
```

## Test and Build

```bash
bun run test
bun run test:e2e
bun run build
bun run web:lint
bun run web:build
```

Install browser runtime once for Playwright E2E:

```bash
bunx playwright install chromium
```

Tests run with `QUEUE_DRIVER=memory` and `RATE_LIMIT_DRIVER=memory` automatically (`NODE_ENV=test`) so no Redis dependency is required for CI/unit execution.

Redis integration checks for queue + distributed rate limiting:

```bash
bun run test:redis
```

Frontend local dev:

```bash
bun run web:dev
```

Frontend uses dev proxy to backend at `http://localhost:3000` by default.

## Thin Slice Endpoints
- `GET /api/v1/health`
- `POST /api/v1/auth/login`
- `POST /api/v1/auth/refresh`
- `POST /api/v1/auth/logout`
- `GET /api/v1/auth/me`
- `GET /api/v1/scan/:assetType/:assetId`
- `GET /api/v1/scan/code/:codeValue`
- `GET /api/v1/work-instructions/:instructionId`
- `POST /api/v1/work-instructions/:instructionId/signatures`
- `GET /api/v1/audit-events`
- `GET /api/v1/issues`
- `POST /api/v1/issues`
- `GET /api/v1/issues/:issueId/history`
- `PATCH /api/v1/issues/:issueId/assign`
- `PATCH /api/v1/issues/:issueId/status`
- `GET /api/v1/forms`
- `POST /api/v1/forms/:templateId/submissions`
- `GET /api/v1/feed`
- `POST /api/v1/feed`

## Post-R1 Endpoints (In Progress)
- `GET /api/v1/skills`
- `POST /api/v1/skills`
- `GET /api/v1/skills/assignments`
- `POST /api/v1/skills/assignments`
- `PATCH /api/v1/skills/assignments/:assignmentId/status`
- `GET /api/v1/skills/matrix`
- `GET /api/v1/huddle/board`
- `POST /api/v1/huddle/cards`
- `PATCH /api/v1/huddle/cards/:cardId`
- `POST /api/v1/work-instructions/:instructionId/publish` (revision-driven retraining assignments)
- `GET /api/v1/mes/kpis` (mock-first MES KPI adapter with retry/timeout controls)
- `POST /api/v1/mes/work-orders`
- `GET /api/v1/mes/work-orders`
- `GET /api/v1/mes/work-orders/:workOrderId`
- `PATCH /api/v1/mes/work-orders/:workOrderId/status`
- `PATCH /api/v1/mes/work-orders/:workOrderId/operations/:operationId`
- `POST /api/v1/mes/work-orders/:workOrderId/events`
- `POST /api/v1/mes/downtime-events`
- `PATCH /api/v1/mes/downtime-events/:eventId/close`
- `GET /api/v1/mes/oee/summary`
- `POST /api/v1/mes/quality-checks`
- `GET /api/v1/mes/quality-checks`
- `POST /api/v1/mes/nonconformances`
- `GET /api/v1/mes/nonconformances`
- `PATCH /api/v1/mes/nonconformances/:nonconformanceId/status`
- `POST /api/v1/mes/exceptions`
- `GET /api/v1/mes/exceptions`
- `PATCH /api/v1/mes/exceptions/:exceptionId/acknowledge`
- `PATCH /api/v1/mes/exceptions/:exceptionId/resolve`
- `POST /api/v1/mes/changeover-standards`
- `GET /api/v1/mes/changeover-standards`
- `PATCH /api/v1/mes/changeover-standards/:standardId`
- `POST /api/v1/mes/changeover-runs`
- `GET /api/v1/mes/changeover-runs`
- `PATCH /api/v1/mes/changeover-runs/:runId/start`
- `PATCH /api/v1/mes/changeover-runs/:runId/complete`
- `POST /api/v1/mes/maintenance-windows`
- `GET /api/v1/mes/maintenance-windows`
- `PATCH /api/v1/mes/maintenance-windows/:windowId/status`
- `POST /api/v1/mes/pm-tasks`
- `GET /api/v1/mes/pm-tasks`
- `PATCH /api/v1/mes/pm-tasks/:taskId/status`
- `POST /api/v1/mes/material-lots`
- `GET /api/v1/mes/material-lots`
- `POST /api/v1/mes/work-orders/:workOrderId/lot-consumptions`
- `GET /api/v1/mes/work-orders/:workOrderId/genealogy`
- `GET /api/v1/mes/dispatch/board`
- `PATCH /api/v1/mes/dispatch/work-orders/:workOrderId/schedule`
- `POST /api/v1/mes/integration-sync`
- `GET /api/v1/mes/integration-sync`
- `GET /api/v1/mes/integration-sync/reconciliation`
- `PATCH /api/v1/mes/integration-sync/:jobId/retry`

## Seed Data
- Machine: `M-100`
- Users:
  - Operator (`authSecret`/PIN: `1234`)
  - Supervisor (`authSecret`/PIN: `9999`)
  - Planner (`authSecret`/PIN: `5555`)
  - Outsider Operator (`authSecret`/PIN: `2222`, scope: `Line B`)

## Note on Local Postgres Port
This repo uses `localhost:55432` by default in `.env.example` to avoid common local collisions on `5432`.
