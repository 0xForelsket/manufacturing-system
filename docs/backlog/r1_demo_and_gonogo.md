# Pilot UAT + Go/No-Go (Standalone MES + Training)

## Objective
Execute a formal role-based UAT cycle and produce a go/no-go record with evidence references before pilot launch.

## Preconditions
- Postgres, Redis, MinIO are running.
- API and web are running.
- Escalation worker is running (`bun run worker:mes-escalations`).
- Seed data loaded (`bun run db:seed` in non-production test environments).

## UAT Roles
- Operator (Line A)
- Planner (Line A)
- Supervisor (Line A)
- QA/Validation reviewer

## Role-Based UAT Script

### Operator Script
1. Login and verify landing on `/mes`.
2. Open `/mes/tablet`, perform execution action.
3. Open `/training/instructions/:instructionId`, submit signature with re-auth.
4. Confirm status/result updates in UI.

Pass criteria:
- No authorization errors in-scope.
- Signature persists and appears in audit trail.

### Planner Script
1. Login and open `/mes/planner`.
2. Schedule/adjust a work order on planner grid.
3. Create handover draft, add entry.
4. Confirm planning controls remain permission-scoped.

Pass criteria:
- Planning actions succeed.
- Execution-only actions remain blocked for planner role.

### Supervisor Script
1. Update exception escalation policy.
2. Validate escalation indicators on `/mes`.
3. Sign off handover and verify unresolved carry-forward.
4. Publish a training instruction revision with retraining enabled.

Pass criteria:
- Policy update is persisted and reflected in APIs/UI.
- Handover signoff locks record.
- Retraining assignments are created on publish.

### QA/Validation Script
1. Verify `/api/v1/health`, `/api/v1/health/ready`, `/api/v1/metrics`.
2. Verify full validation command suite logs are present and green.
3. Verify UAT evidence and traceability references are complete.

Pass criteria:
- Readiness endpoint healthy for required checks.
- No unresolved high-severity validation deviations.

## Go/No-Go Decision Workflow
1. Execute UAT and record outcomes in dated UAT evidence file.
2. Validate ops health and monitoring checks.
3. Review open defects and classify blocking vs non-blocking.
4. Record decision in dated go/no-go record with sign-off owners.

## Blocking Conditions
- Any required readiness check failing (`/health/ready` returns `503`).
- Escalation worker heartbeat stale/error without mitigation.
- Critical security/compliance or data-integrity defect unresolved.
- Missing validation evidence for required workflows.

## Required Evidence Artifacts
- `docs/validation/evidence/<date>_UAT_Execution.md`
- `docs/validation/evidence/<date>_Go_No_Go_Record.md`
- Final command logs (`test`, `build`, `openapi:lint`, `web:lint`, `web:build`, `test:e2e`, `ops:smoke`).
