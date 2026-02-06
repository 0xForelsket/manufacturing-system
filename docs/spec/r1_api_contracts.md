# Standalone MES + Training API Contracts (Core)

## Conventions
- Base URL: `/api/v1`
- Auth: `Authorization: Bearer <access-token-jwt>`
- Content type: `application/json`
- Time format: ISO 8601 UTC
- Error format:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Human readable summary",
    "details": []
  }
}
```

## Foundation Endpoints

### GET `/api/v1/health`
- Purpose: readiness probe.
- Response `200`: `{ "status": "ok", "time": "..." }`

### POST `/api/v1/auth/login`
- Purpose: authenticate user and issue access + refresh tokens.
- Errors: `401 INVALID_CREDENTIALS`, `423 ACCOUNT_LOCKED`, `429 RATE_LIMITED`.

### POST `/api/v1/auth/refresh`
- Purpose: rotate refresh token and issue a new token pair.
- Errors: `401 INVALID_REFRESH_TOKEN`.

### GET `/api/v1/auth/me`
- Purpose: return authenticated user/session context.
- Errors: `401 UNAUTHORIZED`.

### POST `/api/v1/auth/logout`
- Purpose: revoke current session.
- Response `204`.

## Training Endpoints

### GET `/api/v1/work-instructions`
- Purpose: line-scoped list of instructions with latest published version metadata.
- Query:
  - `line` (required)
  - `machineId` (optional)
  - `limit` (optional, default `50`, max `200`)
- Errors:
  - `403 FORBIDDEN`
  - `404 MACHINE_NOT_FOUND`
  - `409 MACHINE_LINE_MISMATCH`

### GET `/api/v1/work-instructions/:instructionId`
- Purpose: fetch published instruction details for signing/training.
- Errors: `404 INSTRUCTION_NOT_FOUND`, `409 NO_PUBLISHED_VERSION`.

### POST `/api/v1/work-instructions/:instructionId/signatures`
- Purpose: record compliant instruction signature with re-authentication.
- Errors:
  - `400 INVALID_SIGNATURE_MEANING`
  - `401 REAUTH_FAILED`
  - `423 SIGNATURE_REAUTH_LOCKED`
  - `429 RATE_LIMITED`

### POST `/api/v1/work-instructions/:instructionId/publish`
- Purpose: publish new instruction revision and optionally create retraining assignments.
- Request fields:
  - `content` (required JSON object, max `256KB`)
  - `assignRetraining` (default `true`)
  - `dueInDays` (`1-365`, default `14`)

### GET `/api/v1/skills`
- Purpose: list skill definitions by line.

### POST `/api/v1/skills`
- Purpose: create line-scoped skill definition.

### GET `/api/v1/skills/assignments`
- Purpose: list skill assignments (manager-scoped or self-scoped).
- Supports cursor pagination (`cursor`) when `sort=createdAt`.
- Response includes `page: { hasMore, nextCursor }`.

### POST `/api/v1/skills/assignments`
- Purpose: assign skill to user in scope.

### PATCH `/api/v1/skills/assignments/:assignmentId/status`
- Purpose: move assignment through `assigned -> in_progress -> completed`.

### GET `/api/v1/skills/matrix`
- Purpose: return line skills matrix.

## Audit Endpoint

### GET `/api/v1/audit-events`
- Purpose: query immutable audit records for supported MES + Training entities.
- Query:
  - `entityType` (required)
  - `entityId` (required)
  - `action` (optional)
  - `from`/`to` (optional)
  - `cursor` (optional)
  - `limit` (optional, default `50`, max `500`)
- Response includes `page: { hasMore, nextCursor }`.
- Errors: `400 UNSUPPORTED_ENTITY_TYPE`, `404 ENTITY_NOT_FOUND`, `403 FORBIDDEN`.

## MES Endpoints
The MES domain contract is maintained in:
- `docs/spec/r25_mes_execution_api_contracts.md`
- `docs/spec/r2_mes_kpi_api_contracts.md`

The running API includes control deck, planner, tablet execution, quality, traceability, dispatch, changeover, maintenance, and integration sync operations under `/api/v1/mes/*`.
