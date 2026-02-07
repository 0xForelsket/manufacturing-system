# Standalone MES + Training

This repository is a standalone manufacturing execution system (MES) with a focused Training domain.

## Product Scope

### Kept
- Auth/session/RBAC/audit foundations
- MES backend + UI
  - `/mes` control deck
  - `/mes/planner`
  - `/mes/tablet`
- Training backend + UI
  - Work instructions + signatures
  - Instruction publish with retraining assignment generation
  - Skills, assignments, and line matrix

### Removed (Hard-Deleted)
- Scan context module
- Issues module
- Forms/checklists module
- Feed/huddle module
- Queue/worker paths used only by removed modules
- Legacy feature flags for removed domains

## Tech Stack
- Backend: Bun + TypeScript + Express + Prisma
- Frontend: React + TypeScript + Vite
- Data: PostgreSQL
- Infra: Redis (rate-limit + shared runtime), MinIO

## Quick Start

1. Install dependencies.

```bash
bun install
cd web && bun install
```

2. Start local services.

```bash
docker compose up -d postgres redis minio
```

3. Configure environment.

```bash
cp .env.example .env
```

Set `CORS_ORIGIN` to your allowed frontend origin list if you are not using local defaults.

4. Run migrations + seed.

```bash
bunx prisma migrate deploy
bun run db:seed
```

5. Start apps.

```bash
bun run dev
bun run web:dev
```

API base URL: `http://localhost:3000/api/v1`
Web base URL: `http://localhost:5173`

## Primary Routes
- `POST /api/v1/auth/login`
- `POST /api/v1/auth/refresh`
- `GET /api/v1/auth/me`
- `POST /api/v1/auth/logout`
- `GET /api/v1/audit-events`
- `GET /api/v1/work-instructions`
- `GET /api/v1/work-instructions/:instructionId`
- `GET /api/v1/work-instructions/:instructionId/versions`
- `GET /api/v1/work-instructions/:instructionId/versions/:version/diff`
- `POST /api/v1/work-instructions/:instructionId/signatures`
- `POST /api/v1/work-instructions/:instructionId/publish`
- `GET /api/v1/skills`
- `POST /api/v1/skills`
- `GET /api/v1/skills/assignments`
- `POST /api/v1/skills/assignments`
- `PATCH /api/v1/skills/assignments/:assignmentId/status`
- `GET /api/v1/skills/matrix`
- `GET /api/v1/mes/kpis`
- MES execution/planning/quality/traceability/dispatch/integration endpoints under `/api/v1/mes/*`
- `PATCH /api/v1/mes/exceptions/:exceptionId/owner`
- `PATCH /api/v1/mes/exceptions/:exceptionId/snooze`
- `POST /api/v1/mes/exceptions/bulk/acknowledge`
- `POST /api/v1/mes/exceptions/bulk/resolve`
- `GET|PUT /api/v1/mes/preferences`
- `GET /api/v1/mes/my-work`
- `GET|POST /api/v1/mes/planner/templates`
- `PATCH|DELETE /api/v1/mes/planner/templates/:templateId`
- `POST /api/v1/mes/dispatch/work-orders/bulk-schedule`
- `GET|PUT /api/v1/mes/exception-escalation-policy`
- `GET /api/v1/mes/exceptions/escalations`
- `GET|POST /api/v1/mes/handovers/templates`
- `PATCH|DELETE /api/v1/mes/handovers/templates/:templateId`
- `POST /api/v1/mes/handovers`
- `GET /api/v1/mes/handovers/current`
- `GET /api/v1/mes/handovers`
- `GET /api/v1/mes/handovers/:handoverId`
- `GET /api/v1/mes/handovers/:handoverId/print-summary`
- `POST /api/v1/mes/handovers/:handoverId/entries`
- `POST /api/v1/mes/handovers/:handoverId/signoff`

See detailed contracts in:
- `docs/spec/r1_api_contracts.md`
- `docs/spec/r25_mes_execution_api_contracts.md`
- `docs/spec/r2_instruction_retraining_api_contracts.md`
- `docs/spec/r2_skills_matrix_api_contracts.md`
- `openapi/r1-thin-slice.yaml`
- `openapi/generated-from-zod.yaml` (generated via Zod schemas)

## Validation Commands

```bash
bun run test
bun run build
bun run openapi:lint
bun run openapi:generate
bun run openapi:check
bun run web:lint
bun run web:build
bun run test:e2e
bun run ops:smoke
```

Install Playwright runtime once if needed:

```bash
bunx playwright install chromium
```

Run escalation automation worker (optional runtime process):

```bash
bun run worker:mes-escalations
```

## Ops Endpoints
- `GET /api/v1/health` (liveness)
- `GET /api/v1/health/ready` (readiness with DB/Redis/worker checks)
- `GET /api/v1/metrics` (Prometheus metrics; internal network use)

## API Notes
- Cursor pagination is available on:
  - `GET /api/v1/audit-events`
  - `GET /api/v1/skills/assignments`
  - `GET /api/v1/mes/work-orders`
  - `GET /api/v1/mes/exceptions` (only when `sort=createdAt`)
- Paginated responses include `page: { hasMore, nextCursor }`.
- JSON payload guardrails:
  - `work-instructions publish content` must be an object (max 256KB).
  - `mes integration payload` must be an object (max 128KB).
  - `mes preferences payload` must be an object (max 32KB; strict schemas for known namespaces).
  - `mes planner template scheduleDefaults` allows only known scheduling keys.

Ops documentation:
- `docs/ops/pilot_operations_runbook.md`
- `docs/ops/monitoring_and_alert_thresholds.md`

## Pilot Runtime Note
- For pilot readiness, run `worker:mes-escalations` as a required process.
- In production-style deployments set `HEALTH_REQUIRE_ESCALATION_WORKER=true` so stale worker heartbeat fails readiness.

## Seed Users
- Operator: `operator1@factory.local` / `1234`
- Supervisor: `supervisor1@factory.local` / `9999`
- Planner: `planner1@factory.local` / `5555`
- Outsider operator (negative-scope testing): `operator2@factory.local` / `2222`
