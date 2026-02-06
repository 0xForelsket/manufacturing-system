# Pilot Operations Runbook (MES + Training)

## Purpose
Provide on-call and shift-supervisor procedures to keep the standalone MES + Training pilot operational, with specific controls for escalation worker health and readiness.

## Required Runtime Processes
1. API service (`bun run start` in deployment or `bun run dev` for local validation).
2. Web service (`bun run web:dev` for local; static host in deployment).
3. Escalation worker (`bun run worker:mes-escalations`).
4. Backing services: Postgres, Redis, MinIO.

## Startup Order
1. Start Postgres, Redis, MinIO.
2. Apply migrations and seed when required:
   - `bunx prisma migrate deploy`
   - `bun run db:seed` (non-production environments)
3. Start API.
4. Start escalation worker.
5. Start web app.
6. Verify:
   - `GET /api/v1/health` returns `200`.
   - `GET /api/v1/health/ready` returns `200` and `status: ready`.
   - `GET /api/v1/metrics` returns Prometheus text.

## Operational Smoke Procedure
Run after startup and after incidents:

```bash
bun run ops:smoke
```

Expected: all checks pass (`/health`, `/health/ready`, `/metrics`).

## Incident Triage

### 1) `GET /health/ready` returns `503`
- Inspect failing check in payload (`database`, `redis`, `mesEscalationsWorker`).
- If DB failed: verify database connectivity/credentials and migration state.
- If Redis failed: verify Redis service availability and network path.
- If worker failed/stale:
  - check worker process logs for cycle failures.
  - restart worker process.
  - confirm heartbeat age returns below stale threshold.

### 2) Worker stale or in `error` status
- Restart worker: `bun run worker:mes-escalations`.
- Verify heartbeat update through `/health/ready` and `/metrics`:
  - `mes_worker_heartbeat_age_seconds{worker="mes-escalations"}`
  - `mes_worker_total_cycles{worker="mes-escalations"}`
- If repeated failures: capture stack traces and create incident ticket.

### 3) Escalation backlog concerns
- Review `/mes/exceptions` and `/mes/exceptions/escalations` for overdue patterns.
- Confirm policy is active via `/mes/exception-escalation-policy?line=...`.
- Validate worker process is running and healthy.

## Restart Procedure
1. Gracefully stop API and worker.
2. Restart API first, then worker.
3. Re-run `bun run ops:smoke`.
4. Record incident outcome in go/no-go record for pilot governance.

## Rollback Procedure
1. Stop API and worker.
2. Roll back to previous release artifact.
3. Re-run migrations only if rollback playbook requires it (avoid destructive rollbacks on production data).
4. Start previous API + worker versions.
5. Run `bun run ops:smoke` and verify core MES/Training flows.

## Escalation Matrix
- L1: Shift supervisor validates runtime and restarts worker/API.
- L2: MES platform engineer investigates persistent readiness failures.
- L3: Validation/QA lead reviews impact and approves temporary operational controls if required.
