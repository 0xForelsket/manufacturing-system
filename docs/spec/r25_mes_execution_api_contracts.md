# R2.5 MES Execution API Contracts

## Conventions
- Base URL: `/api/v1`
- Auth: `Authorization: Bearer <access-token-jwt>`
- Content type: `application/json`
- Time format: ISO 8601 UTC

## Permissions
- `mes:read`
- `mes:plan`
- `mes:execute`
- `mes:manage`

Default role mapping:
- Planner: `mes:read`, `mes:plan`
- Operator: `mes:read`, `mes:execute`
- Supervisor and above: `mes:read`, `mes:plan`, `mes:execute`, `mes:manage`

## Endpoint Groups

### 1) Execution Core
- `POST /mes/work-orders`
- `GET /mes/work-orders`
- `GET /mes/work-orders/:workOrderId`
- `PATCH /mes/work-orders/:workOrderId/status`
- `PATCH /mes/work-orders/:workOrderId/operations/:operationId`
- `POST /mes/work-orders/:workOrderId/events`

Scheduling metadata carried on work orders:
- `priority` (`1-5`, default `3`)
- `plannedDurationMinutes` (`5-1440`, optional)
- `scheduledStartAt` (optional)
- `scheduledEndAt` (derived from start + duration when available)
- `dueAt` (optional)
- `schedulerNote` (optional)

Permission split:
- Planning endpoints: `POST /mes/work-orders`, `PATCH /mes/dispatch/work-orders/:workOrderId/schedule` require `mes:plan`.
- Operator execution endpoints require `mes:execute`.
- Manage-only lifecycle endpoints (e.g. nonconformance disposition, integration retry) require `mes:manage`.

Pagination:
- `GET /mes/work-orders` supports optional cursor pagination via `cursor`.
- Response includes `page: { hasMore, nextCursor }`.

### 2) Downtime + OEE
- `POST /mes/downtime-events`
- `PATCH /mes/downtime-events/:eventId/close`
- `GET /mes/oee/summary`

### 3) Quality
- `POST /mes/quality-checks`
- `GET /mes/quality-checks`
- `POST /mes/nonconformances`
- `GET /mes/nonconformances`
- `PATCH /mes/nonconformances/:nonconformanceId/status`

### 4) Traceability/Genealogy
- `POST /mes/material-lots`
- `GET /mes/material-lots`
- `POST /mes/work-orders/:workOrderId/lot-consumptions`
- `GET /mes/work-orders/:workOrderId/genealogy`

Signature checkpoint:
- Work order completion/cancel requires credential re-auth in `PATCH /mes/work-orders/:workOrderId/status`.

### 5) Dispatch
- `GET /mes/dispatch/board`
- `PATCH /mes/dispatch/work-orders/:workOrderId/schedule`

Dispatch board response includes:
- Summary counters: `latePlanned`, `conflicted`, `openExceptions` (in addition to planned/inProgress/completed/cancelled totals)
- Item-level signals: `isLate`, `conflictWorkOrderIds`
- Scheduling fields listed in Execution Core

Schedule patch supports:
- `scheduledStartAt`
- `plannedDurationMinutes` (`null` clears)
- `priority`
- `dueAt` (`null` clears)
- `schedulerNote` (`null` clears)

### 6) Exceptions (R2.7 Stream 1)
- `POST /mes/exceptions` (raise line exception, `mes:execute`)
- `GET /mes/exceptions` (line exception inbox, `mes:read`)
- `PATCH /mes/exceptions/:exceptionId/acknowledge` (`mes:execute`)
- `PATCH /mes/exceptions/:exceptionId/resolve` (`mes:manage`)
- `GET /mes/exception-escalation-policy` (`mes:read`)
- `PUT /mes/exception-escalation-policy` (`mes:manage`)
- `GET /mes/exceptions/escalations` (`mes:read`)

Pagination:
- `GET /mes/exceptions` supports optional cursor pagination when `sort=createdAt`.
- Response includes `page: { hasMore, nextCursor }`.
- Requests using `cursor` with other sort fields return `400 CURSOR_SORT_NOT_SUPPORTED`.

Exception statuses:
- `open`
- `acknowledged`
- `resolved`

Escalation/SLA fields on exception payloads:
- `ackDueAt`
- `resolveDueAt`
- `escalationLevel`
- `lastEscalatedAt`

Escalation policy payload:
- `line`
- `acknowledgeWithinMinutes`
- `resolveWithinMinutes`
- `escalationIntervalMinutes`
- `escalationRoles[]`
- `active`

### 7) Planner Grid + Changeover (R2.7 Stream 2)
- `POST /mes/changeover-standards` (`mes:plan`)
- `GET /mes/changeover-standards` (`mes:read`)
- `PATCH /mes/changeover-standards/:standardId` (`mes:plan`)
- `POST /mes/changeover-runs` (`mes:plan`)
- `GET /mes/changeover-runs` (`mes:read`)
- `PATCH /mes/changeover-runs/:runId/start` (`mes:execute`)
- `PATCH /mes/changeover-runs/:runId/complete` (`mes:execute`)

Changeover run statuses:
- `planned`
- `in_progress`
- `completed`
- `cancelled`

Setup loss calculation:
- `actualMinutes = endedAt - startedAt` (rounded to minute, lower bound `0`)
- `setupLossMinutes = actualMinutes - expectedMinutes`
- Positive values indicate a setup overrun; negative values indicate setup beat target.

### 8) Maintenance Windows + PM Lockouts (R2.7 Stream 3)
- `POST /mes/maintenance-windows` (`mes:plan`)
- `GET /mes/maintenance-windows` (`mes:read`)
- `PATCH /mes/maintenance-windows/:windowId/status` (`mes:plan`)
- `POST /mes/pm-tasks` (`mes:manage`)
- `GET /mes/pm-tasks` (`mes:read`)
- `PATCH /mes/pm-tasks/:taskId/status` (`mes:manage`)

Maintenance window statuses:
- `scheduled`
- `completed`
- `cancelled`

PM task statuses:
- `open`
- `in_progress`
- `resolved`
- `cancelled`

Planning lockout behavior:
- `POST /mes/work-orders` and `PATCH /mes/dispatch/work-orders/:workOrderId/schedule` block with `409` when:
  - scheduled interval overlaps a `scheduled` maintenance window for the machine/line, or
  - an open/in-progress PM task has `lockPlanning=true` for the machine/line.
- Dispatch board response now includes:
  - Summary counters: `maintenanceWindows`, `pmLockouts`, `planningBlocked`
  - Item-level signals: `maintenanceWindowIds`, `pmLockoutTaskIds`, `isPlanningLocked`

### 9) Shift Handover Logbook (MT-207)
- `POST /mes/handovers` (`mes:plan`)
- `GET /mes/handovers/current` (`mes:read`)
- `GET /mes/handovers` (`mes:read`)
- `GET /mes/handovers/:handoverId` (`mes:read`)
- `POST /mes/handovers/:handoverId/entries` (`mes:plan`)
- `POST /mes/handovers/:handoverId/signoff` (`mes:manage`)

Handover statuses:
- `draft`
- `signed_off`

Signoff behavior:
- Once signed off, handover is immutable.
- Unresolved exceptions for the same line are auto-carried as handover entries when missing.

### 10) Integration + Reconciliation
- `POST /mes/integration-sync`
- `GET /mes/integration-sync`
- `GET /mes/integration-sync/reconciliation`
- `PATCH /mes/integration-sync/:jobId/retry`

Payload constraints:
- `POST /mes/integration-sync` accepts object payloads only (max `128KB`).

### 11) Pilot Ops Surfaces (R2.8)
- `GET /health` (liveness, unauthenticated)
- `GET /health/ready` (readiness with DB + Redis + worker heartbeat checks, unauthenticated)
- `GET /metrics` (Prometheus text exposition, unauthenticated internal endpoint)

Readiness semantics:
- `200` when required checks are healthy.
- `503` when one or more required checks fail.
- Optional worker mode is controlled by `HEALTH_REQUIRE_ESCALATION_WORKER`.

Worker supervision contract:
- Worker name: `mes-escalations`
- Stale threshold: `WORKER_HEARTBEAT_STALE_SECONDS`
- Status values: `starting`, `healthy`, `error`, `stopped`

### 12) User Nice-to-Haves (R2.9 A-E)
- Exception inbox QoL:
  - `PATCH /mes/exceptions/:exceptionId/owner`
  - `PATCH /mes/exceptions/:exceptionId/snooze`
  - `POST /mes/exceptions/bulk/acknowledge`
  - `POST /mes/exceptions/bulk/resolve`
  - `GET /mes/exceptions` supports `ownerUserId`, `includeSnoozed`, `search`, `sort`
- Planner power tools:
  - `GET|POST /mes/planner/templates`
  - `PATCH|DELETE /mes/planner/templates/:templateId`
  - `POST /mes/dispatch/work-orders/bulk-schedule` (`dryRun` supported, per-item non-atomic results)
- Handover usability:
  - `GET|POST /mes/handovers/templates`
  - `PATCH|DELETE /mes/handovers/templates/:templateId`
  - `POST /mes/handovers` supports optional `templateId` prefill
  - `GET /mes/handovers/:handoverId/print-summary`
  - Handover entry exception payload includes `exception.createdAt` for aging badges
- Personal productivity:
  - `GET|PUT /mes/preferences` for saved filters and dashboard layout persistence
  - `GET /mes/my-work` aggregator (`exceptions`, `retrainingDueSoon`, `assignedOperations`, `pendingHandovers`)

Preference payload constraints:
- `PUT /mes/preferences` accepts object payloads only (max `32KB`).
- Known namespaces enforce strict schemas:
  - `mes.exception.saved_filters`
  - `mes.dashboard.layout`

Planner template constraints:
- `POST|PATCH /mes/planner/templates` restricts `scheduleDefaults` to known scheduling keys (`machineId`, `scheduledStartAt`, `plannedDurationMinutes`, `dueAt`, `priority`, `schedulerNote`).

## Error Families
- `401 UNAUTHORIZED`
- `403 FORBIDDEN`
- `404 *_NOT_FOUND`
- `409 *_MISMATCH | *_OUT_OF_SCOPE | INVALID_*_TRANSITION | *_INSUFFICIENT_QUANTITY`
- `409 INVALID_MES_EXCEPTION_STATUS_TRANSITION`
- `409 HANDOVER_LOCKED | HANDOVER_ENTRY_DUPLICATE | MES_EXCEPTION_LINE_MISMATCH`
- `409 INVALID_CHANGEOVER_RUN_STATUS_TRANSITION | INVALID_CHANGEOVER_TIMESTAMPS`
- `409 MAINTENANCE_WINDOW_CONFLICT | PM_LOCKOUT_ACTIVE | INVALID_MAINTENANCE_WINDOW_STATUS_TRANSITION | INVALID_PM_TASK_STATUS_TRANSITION`
- `422 VALIDATION_ERROR | MES_SIGNATURE_REQUIRED`
- `422 INVALID_MAINTENANCE_WINDOW | PM_RESOLUTION_NOTE_REQUIRED`

## Residual Risks
- External notification channels (email/paging/chat) are out of scope; escalation alerts are in-app and audit-driven.
- Monitoring endpoints assume trusted network boundaries for access control.
