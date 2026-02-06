# R1 Demo Script and Go/No-Go Checklist

## Demo Objective
Demonstrate the regulated thin slice from operator and supervisor perspectives with traceability.

## Demo Preconditions
- Local dependencies running: Postgres, Redis, MinIO
- DB migrated and seeded
- API running
- Optional worker running for notification processing

## Demo Script

### Step 0: Authenticate and obtain access token
- Call `POST /api/v1/auth/login` with operator credentials.
- Expected: access token + refresh token + session id returned.

### Step 1: Operator scans in-scope asset
- Call `GET /api/v1/scan/machine/M-100` with operator bearer token.
- Expected: 200 response with asset context and current instruction.

### Step 2: Operator opens instruction details
- Call `GET /api/v1/work-instructions/:instructionId`.
- Expected: published version and signature requirement returned.

### Step 3: Operator signs instruction acknowledgment
- Call `POST /api/v1/work-instructions/:instructionId/signatures` with valid credential.
- Expected: signature created, with version and timestamp.

### Step 4: Operator creates issue
- Call `POST /api/v1/issues` with machine/category/priority/title/description.
- Expected: issue created and `notificationQueued=true`.

### Step 5: Supervisor reviews audit trail
- Call `GET /api/v1/audit-events` for work instruction and issue entities.
- Expected: includes `signature.created`, `issue.created`, and `issue.notification_enqueued`.

### Step 6: Negative access checks
- Missing auth header on protected route -> `401`.
- Out-of-scope user scan for `M-100` -> `403`.
- Operator access to audit endpoint -> `403`.

## R1 Go/No-Go Checklist

| Category | Check | Result (Pass/Fail) | Evidence |
|---|---|---|---|
| Compliance | Part 11 validation artifacts completed and QA approved |  |  |
| Compliance | Signature records include required metadata |  |  |
| Compliance | Audit trail available and immutable for regulated actions |  |  |
| Security | Auth required for protected endpoints |  |  |
| Security | RBAC and scope checks enforced |  |  |
| Reliability | Notification enqueue path functional (memory in test, redis in runtime) |  |  |
| Reliability | Build and test suite passing |  |  |
| Operations | Redis/MinIO/Postgres dependency health verified |  |  |
| Adoption | Pilot users can complete core thin-slice workflows |  |  |

## Decision
- Go / No-Go:
- Decision Date:
- Decision Owners:
- Required follow-up actions:
