# Standalone MES + Training Pilot Demo and Go/No-Go

## Demo Objective
Demonstrate operator, planner, and supervisor flows in the standalone MES app with Training controls.

## Preconditions
- Postgres, Redis, MinIO running
- Migrations applied and seed loaded
- API + web apps running

## Demo Script

### Step 1: Login and land on MES
- Call `POST /api/v1/auth/login`.
- Open web app and verify post-login route is `/mes`.

### Step 2: MES control deck workflow
- Load KPI + dispatch data on `/mes`.
- Verify line scope filtering.

### Step 3: MES tablet execution
- Open `/mes/tablet` and run an execution action (event/status change).
- Verify action persists and appears in current session data.

### Step 4: MES planner workflow
- Open `/mes/planner`.
- Verify scheduling/changeover/maintenance data load and planner actions succeed.

### Step 5: Training instruction sign-off
- Open `/training`, select an instruction, sign published version.
- Verify signature record creation.

### Step 6: Training publish + retraining
- Publish a new instruction version with retraining enabled.
- Verify retraining assignments are created.

### Step 7: Skills matrix progression
- Open `/training/skills`.
- Verify assignment status progression and matrix updates.

### Step 8: Audit verification
- Query `GET /api/v1/audit-events` for instruction/skill/mes entities.
- Verify immutable records for signature, publish, retraining, and MES actions.

## Go/No-Go Checklist

| Category | Check | Result (Pass/Fail) | Evidence |
|---|---|---|---|
| Scope | Only MES + Training routes and UI modules are present |  |  |
| Security | Auth/session/RBAC/line-scope enforcement behaves correctly |  |  |
| Compliance | Signature and audit controls work for training flows |  |  |
| Operations | MES control deck/planner/tablet flows operate on seeded data |  |  |
| Quality | Required test/build/lint/e2e commands pass |  |  |
| Readiness | Pilot users can complete end-to-end MES + Training workflows |  |  |

## Decision
- Go / No-Go:
- Decision Date:
- Decision Owners:
- Follow-up actions:
