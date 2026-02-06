# AGENT.md

Last updated: 2026-02-07

This file is the working memory + runbook for contributors implementing the R1 thin slice and post-R1 increments.

## Post-R1 Increment Snapshot

Naming update:
- Full in-app MES product scope is tracked as `R2.5` (see `docs/backlog/r25_mes_epic.md`).
- Existing `R2-004` remains the mock-first/read-only MES KPI adapter + dashboard slice.
- `R2.5` full in-app MES scope is now implemented as backend workflow APIs and DB models.

Started post-R1 work:
- R2 Skills Matrix core (backend-first) is now implemented:
  - `GET /api/v1/skills`
  - `POST /api/v1/skills`
  - `GET /api/v1/skills/assignments`
  - `POST /api/v1/skills/assignments`
  - `PATCH /api/v1/skills/assignments/:assignmentId/status`
  - `GET /api/v1/skills/matrix`
- DB models added: `Skill`, `SkillAssignment`
- R2-002 retraining trigger implemented:
  - `POST /work-instructions/:instructionId/publish` creates new published revision and (optionally) retraining assignments
  - Retraining assignments link to `InstructionVersion` via `triggeredByInstructionVersionId`
- Permission set added: `skill:read`, `skill:manage`, `skill:update_self`
- Added `work_instruction:manage` for controlled republish operations
- Integration tests added: `tests/post-r1-skills.test.ts`
- Retraining tests added: `tests/post-r1-retraining.test.ts`
- API contract doc: `docs/spec/r2_skills_matrix_api_contracts.md`
- R2-003 Huddle Board core (backend + frontend) is now implemented:
  - `GET /api/v1/huddle/board`
  - `POST /api/v1/huddle/cards`
  - `PATCH /api/v1/huddle/cards/:cardId`
- DB model added: `HuddleCard` with `HuddleCardStatus`
- Permission set added: `huddle:read`, `huddle:create`, `huddle:update`
- R2-004 MES KPI read adapter (mock-first) is now implemented:
  - `GET /api/v1/mes/kpis`
  - Adapter service with `mock|http` driver support and configurable retry/timeout
- Permission added: `mes:read`
- Contract tests added: `tests/post-r1-mes-kpi.test.ts`, `tests/mes-kpi-adapter.test.ts`
- API contract doc: `docs/spec/r2_mes_kpi_api_contracts.md`
- R2.5 full MES workflows implemented:
  - Execution core: work orders, operations, production events
  - Downtime + OEE summary
  - Quality checks + nonconformance lifecycle
  - Material lots, consumption, genealogy
  - Dispatch board + schedule updates
  - Integration sync queue + reconciliation + retry
- R2.5 integration coverage: `tests/post-r25-mes-full.test.ts`
- API contract doc: `docs/spec/r25_mes_execution_api_contracts.md`
- Planner role + planning permission now implemented:
  - Role: `planner`
  - Permission: `mes:plan`
  - Planner can create/schedule work orders and read MES views, but cannot run execution actions
- Frontend pages added:
  - `web/src/features/skills/skills-page.tsx`
  - `web/src/features/huddle/huddle-page.tsx`
- Frontend MES Control Deck page added (KPI + dispatch controls):
  - `web/src/features/mes/mes-page.tsx`
- Frontend MES Tablet Mode page added:
  - `web/src/features/mes/mes-tablet-page.tsx`
- E2E coverage added: `tests/e2e/r2-skills-huddle.spec.ts`
- E2E coverage added for MES control deck: `tests/e2e/r2-mes-kpi.spec.ts`
- E2E coverage added for MES tablet mode: `tests/e2e/r25-mes-tablet.spec.ts`
- R2-005 offline queue expansion completed:
  - Queue now supports issue status updates and feed post creates
  - Backend idempotency keys added for these write paths
- R2.7 enterprise nice-to-have stream started (scheduling + exceptions):
  - Work order scheduling metadata now supports priority, planned duration, due date, and planner note
  - Dispatch board now surfaces late planned work and schedule conflicts
  - MES exception workflow implemented (`/mes/exceptions*`) with raise/acknowledge/resolve lifecycle
  - Exception inbox added to both control deck and tablet mode
- R2.7 planner grid + changeover stream implemented:
  - New planner page at `/mes/planner` for drag/drop-style time-grid resequencing
  - New changeover standard APIs: `/mes/changeover-standards*`
  - New changeover run + setup-loss APIs: `/mes/changeover-runs*`
  - Setup loss tracking now reports expected vs actual minutes and aggregate positive loss rollups
  - E2E coverage added: `tests/e2e/r27-planner-grid.spec.ts`
- R2.7 maintenance lockout stream implemented:
  - New maintenance window APIs: `/mes/maintenance-windows*`
  - New PM task lockout APIs: `/mes/pm-tasks*`
  - Schedule create/patch now blocks against reserved maintenance windows and open PM lockout tasks
  - Planner grid surfaces maintenance/PM lockout status and blocks drag/drop scheduling into locked slots

## R1 Status Snapshot

Implemented backend scope:
- Auth/login/refresh/logout + lockout/rate-limit behavior
- Scan context by asset (`/scan/:assetType/:assetId`) and by code (`/scan/code/:codeValue`)
- Work instruction fetch + Part 11 style e-signature capture
- Audit event query/filtering
- Issues: create, list, assign, status updates, timeline history
- Forms/checklists: template list + submission
- Factory feed: list + post create

Implemented frontend scope:
- Login with lockout/rate-limit messaging
- Scan context resolution
- Camera QR scan path with manual fallback
- Instruction detail + signature re-auth modal
- Issue create + supervisor assign/resolve controls
- Forms/checklist execution and submit
- Offline queue + sync for issue/form submissions + issue status/feed writes
- Factory feed posting/stream
- Supervisor audit filtering + CSV export

Validation status:
- Unit/integration tests: passing
- Frontend lint/build: passing
- Playwright E2E: passing (`tests/e2e/r1-workflows.spec.ts`, `tests/e2e/r2-skills-huddle.spec.ts`, `tests/e2e/r2-mes-kpi.spec.ts`, `tests/e2e/r25-mes-tablet.spec.ts`, `tests/e2e/r27-planner-grid.spec.ts`)
- Evidence/logs captured in `docs/validation/evidence/`

## What We Learned (Important)

1. Route ordering matters in Express.
- Keep `/scan/code/:codeValue` declared before `/scan/:assetType/:assetId`.
- Otherwise `code` can be misread as `assetType`.

2. Offline-safe writes need idempotency.
- `POST /issues` and `POST /forms/:templateId/submissions` accept optional `operationId`.
- Replay returns `200` + `operationReplayed: true` instead of duplicating records.
- DB uniqueness is enforced for these operation ids.

3. Issue lifecycle requires explicit authorization + transition validation.
- Assign/status endpoints require `issue:update`.
- Status transitions must be validated server-side.
- Assignment and status changes should be written to history tables for traceability.

4. Migration safety for non-empty databases.
- Adding non-null timestamp columns may require temporary defaults during migration.
- Backfill safely, then remove defaults if the runtime should control writes.

5. Keep docs/contracts in sync with shipped behavior.
- If endpoint behavior changes, update both `docs/spec/r1_api_contracts.md` and `openapi/r1-thin-slice.yaml`.

6. External adapter calls need explicit timeout + retry boundaries.
- Use bounded retries with exponential backoff for transient faults.
- Treat upstream schema mismatches as hard failures (no blind retries).

7. Prefer permission-driven UI gating over role-name checks.
- Frontend MES controls now gate on explicit permissions (`mes:plan`, `mes:execute`, `mes:manage`).
- Keep session payload permissions in sync with backend role mapping.

8. Scheduling UX needs explicit conflict and lateness signals.
- Priority/duration/due-date fields are not enough alone; dispatch responses should return `isLate` and `conflictWorkOrderIds`.
- A summarized conflict count (`summary.conflicted`) and late-planned count (`summary.latePlanned`) make planner triage faster.

9. Exception management should be role-split by action.
- `mes:execute` can raise and acknowledge line exceptions.
- `mes:manage` should resolve exceptions with required resolution notes.

10. Setup-loss tracking should reuse planner expectations.
- Capture `expectedMinutes` from standard work or explicit planner entry at run creation.
- At run completion, compute `actualMinutes` and `setupLossMinutes` server-side for consistent reporting.
- Keep run lifecycle status transitions strict (`planned -> in_progress -> completed|cancelled`) for traceability.

11. Planning safety checks need both machine-time overlap and machine lock state.
- Maintenance windows should block only when scheduled machine-time overlaps reserved intervals.
- PM lockouts should block all scheduling for affected machine scope until status moves to `resolved`/`cancelled`.
- Keep UI pre-checks in planner grid, but enforce lockouts server-side for all planning endpoints.

## Basic Workflows

### 1) Local Setup

```bash
bun install
docker compose up -d postgres redis minio
cp .env.example .env
bunx prisma migrate dev --name init
bun run db:seed
```

### 2) Day-to-Day Development

Backend API:
```bash
bun run dev
```

Frontend:
```bash
bun run web:dev
```

Optional worker:
```bash
bun run worker:notifications
```

### 3) Core Product Workflows (R1)

Operator scan + checklist + issue capture:
1. Operator logs in and resolves machine via scan context (`M-100` in seed).
2. Operator opens `Forms`, completes required checklist fields, and submits.
3. Operator opens `Issues`, creates issue with title/description/category/priority.
4. If offline, issue/form submit is queued and replayed when sync runs.

Supervisor assignment + resolution:
1. Supervisor logs in and resolves the same machine.
2. Supervisor opens `Issues`, assigns issue (self or scoped user).
3. Supervisor updates status (`open` -> `in_progress` -> `resolved`/`closed`).
4. History is available via `/issues/:issueId/history`.

Factory feed workflow:
1. User opens `Feed`.
2. Creates announcement or call-for-help post scoped to line/machine.
3. Feed stream reflects newly published post in line scope.

Post-R1 skills matrix workflow:
1. Supervisor creates line-scoped skills (`POST /skills`).
2. Supervisor assigns skills to in-scope users (`POST /skills/assignments`).
3. Operator moves assignment to `in_progress` then `completed` (`PATCH /skills/assignments/:id/status`).
4. Supervisor reviews matrix view (`GET /skills/matrix`) for completion rollup.

Post-R1 instruction retraining workflow:
1. Supervisor republishes controlled content (`POST /work-instructions/:instructionId/publish`).
2. System archives previous published revision and creates a new published version.
3. If retraining is enabled, system creates line-scoped retraining assignments linked to that version.

Post-R1 huddle board workflow:
1. Supervisor or operator opens `Huddle` for an in-scope line.
2. User creates blocker card with optional owner/due date.
3. Team updates blocker status (`open`, `in_progress`, `blocked`, `done`) during shift huddles.
4. Board view surfaces open issues + calls-for-help context for the same line.

Post-R1 MES Control Deck workflow:
1. Client requests `GET /mes/kpis?line=<line>&windowMinutes=<window>` (optional `machineId`).
2. API enforces line scope and validates machine-line consistency.
3. Adapter returns mock KPI snapshot by default (`MES_KPI_DRIVER=mock`).
4. In `http` mode, adapter applies timeout + retry controls before returning snapshot or explicit upstream error.
5. Frontend `/mes` control deck visualizes KPI status cards/trends and includes dispatch board execution controls.

Planner MES workflow:
1. Planner logs in (`planner1@factory.local`, PIN `5555`) with line scope.
2. Planner creates/schedules work orders (`POST /mes/work-orders`, `PATCH /mes/dispatch/work-orders/:id/schedule`).
3. Planner can view MES dispatch/KPI data but cannot execute production actions (`mes:execute` required).

R2.5 MES execution workflow:
1. Supervisor creates/schedules work order (`POST /mes/work-orders`, dispatch schedule endpoint).
2. Operator starts work order/operations and logs production events.
3. Team logs downtime events and reviews OEE summary.
4. Operator records quality checks; supervisor manages nonconformance lifecycle.
5. Material lots are received, consumed, and traced through genealogy endpoint.
6. Integration sync jobs are queued/retried and monitored via reconciliation endpoint.

MES tablet mode workflow:
1. Operator opens `/mes/tablet` for touch-first line station execution.
2. Operator starts/completes work orders, updates operation status, and logs production events.
3. Operator captures downtime, quality checks, lot consumption, and genealogy checks from one page.
4. Supervisor/manager can disposition nonconformances from tablet mode.

R2.7 scheduling + exceptions workflow:
1. Planner creates/schedules orders with `priority`, `plannedDurationMinutes`, `dueAt`, and `schedulerNote`.
2. Dispatch board highlights `late` and `conflict` states so planners can resequence quickly.
3. Operators raise exceptions from control deck/tablet as disruptions occur.
4. Line leads acknowledge exceptions; supervisors/managers resolve with resolution notes.

R2.7 planner grid + changeover workflow:
1. Planner opens `/mes/planner` and drags planned work orders into machine/time slots.
2. Grid drop updates machine assignment + scheduled start in one schedule patch.
3. Planner defines/reuses changeover standards (`/mes/changeover-standards`) with expected minutes + steps.
4. Planner creates changeover runs (`/mes/changeover-runs`) tied to a standard/work order.
5. Operator starts/completes runs; backend computes setup loss (`actualMinutes - expectedMinutes`).
6. Planner and supervisors review setup-loss summary rollups to identify recurring setup overruns.

R2.7 maintenance lockout workflow:
1. Planner reserves maintenance windows (`/mes/maintenance-windows`) for line/machine time blocks.
2. Manager opens PM tasks with optional planning lock (`/mes/pm-tasks`).
3. Any schedule create/patch overlapping reserved windows or open PM lockouts is rejected (`409`).
4. Planner grid highlights blocked slots and machine lock states before drop.
5. PM tasks move through `open -> in_progress -> resolved/cancelled` with required closure note.

### 4) Database Change Workflow

1. Update `prisma/schema.prisma`.
2. Create/apply migration locally:
```bash
bunx prisma migrate dev --name <short_change_name>
```
3. Regenerate client if needed:
```bash
bunx prisma generate
```
4. Commit both schema and migration SQL directory.

### 5) Test and Validation Workflow

Standard checks:
```bash
bun run test
bun run build
bun run web:lint
bun run web:build
```

Redis-specific integration checks:
```bash
bun run test:redis
```

Playwright E2E:
```bash
bunx playwright install chromium
bun run test:e2e
```

### 6) API + Spec Sync Workflow

When adding/changing endpoints:
1. Update route handlers and auth permissions.
2. Update API contract doc: `docs/spec/r1_api_contracts.md`.
3. Update OpenAPI: `openapi/r1-thin-slice.yaml`.
4. Validate YAML parses.
5. Update validation evidence docs if behavior/test scope changed.

### 7) Commit-Ready Checklist

- New behavior covered by tests (or documented gap)
- Lint/build/tests pass locally
- Prisma schema + migrations committed together
- Contracts/docs updated for endpoint changes
- Validation evidence updated for major workflow additions

## Primary File Map

Backend routes:
- `src/routes/scan.ts`
- `src/routes/issues.ts`
- `src/routes/forms.ts`
- `src/routes/feed.ts`
- `src/routes/skills.ts`
- `src/routes/huddle.ts`
- `src/routes/mes.ts`

Auth and permissions:
- `src/auth/types.ts`
- `src/auth/permissions.ts`

Frontend workflow pages:
- `web/src/features/scan/scan-page.tsx`
- `web/src/features/instructions/instruction-page.tsx`
- `web/src/features/feed/feed-page.tsx`
- `web/src/features/skills/skills-page.tsx`
- `web/src/features/huddle/huddle-page.tsx`
- `web/src/features/mes/mes-page.tsx`
- `web/src/features/mes/mes-tablet-page.tsx`
- `web/src/features/mes/mes-planner-page.tsx`
- `web/src/lib/offline-queue.ts`
- `web/src/lib/permissions.ts`

Contracts and specs:
- `docs/spec/r1_api_contracts.md`
- `openapi/r1-thin-slice.yaml`
- `docs/spec/r1_ui_flows.md`
- `docs/spec/r1_user_journeys.md`
- `docs/spec/r2_skills_matrix_api_contracts.md`
- `docs/spec/r2_instruction_retraining_api_contracts.md`
- `docs/spec/r2_mes_kpi_api_contracts.md`
- `docs/spec/r25_mes_execution_api_contracts.md`
- `docs/backlog/r27_mes_enterprise_nice_to_haves.md`

Validation artifacts:
- `docs/validation/README.md`
- `docs/validation/evidence/`
