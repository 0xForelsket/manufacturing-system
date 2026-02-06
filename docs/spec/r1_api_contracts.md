# R1 API Contracts (Thin Slice)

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

## Endpoints

### GET `/api/v1/health`
- Purpose: readiness probe
- Response `200`:

```json
{ "status": "ok", "time": "2026-02-06T00:00:00.000Z" }
```

### POST `/api/v1/auth/login`
- Purpose: authenticate user and issue access + refresh tokens
- Request:

```json
{
  "email": "operator1@factory.local",
  "secret": "1234"
}
```
- Response `200`:

```json
{
  "tokenType": "Bearer",
  "accessToken": "<jwt>",
  "accessTokenExpiresAt": "2026-02-06T00:15:00.000Z",
  "refreshToken": "<opaque-refresh-token>",
  "refreshTokenExpiresAt": "2026-02-13T00:00:00.000Z",
  "sessionId": "sess_123",
  "user": {
    "id": "u_001",
    "email": "operator1@factory.local",
    "displayName": "Operator One",
    "role": "operator",
    "scopes": [{ "scopeType": "line", "scopeValue": "Line A" }]
  }
}
```
- Errors: `401 INVALID_CREDENTIALS`
- Additional security errors: `423 ACCOUNT_LOCKED`, `429 RATE_LIMITED`

### POST `/api/v1/auth/refresh`
- Purpose: rotate refresh token and issue new token pair
- Request:

```json
{
  "refreshToken": "<opaque-refresh-token>"
}
```
- Response `200`: same shape as `/auth/login`
- Errors: `401 INVALID_REFRESH_TOKEN`

### POST `/api/v1/auth/logout`
- Purpose: revoke current session (access token becomes unusable)
- Auth: access token required
- Response `204`

### GET `/api/v1/scan/:assetType/:assetId`
- Purpose: resolve QR deep link context
- Params:
  - `assetType`: `machine | workstation | line`
  - `assetId`: string
- Response `200`:

```json
{
  "asset": {
    "type": "machine",
    "id": "M-100",
    "name": "Filler 1",
    "line": "Line A"
  },
  "instructions": [
    {
      "instructionId": "wi_123",
      "title": "Start-up Checklist",
      "version": 3,
      "status": "published"
    }
  ],
  "quickActions": ["report_issue", "start_checklist"]
}
```
- Errors: `401 UNAUTHORIZED`, `403 FORBIDDEN`, `404 ASSET_NOT_FOUND`, `422 VALIDATION_ERROR`

### GET `/api/v1/scan/code/:codeValue`
- Purpose: resolve scan context from QR/asset code value
- Response `200`: same shape as `/scan/:assetType/:assetId` plus `codeValue`
- Errors: `401 UNAUTHORIZED`, `403 FORBIDDEN`, `404 ASSET_CODE_NOT_FOUND`

### GET `/api/v1/work-instructions/:instructionId`
- Purpose: fetch published instruction details
- Response `200`:

```json
{
  "instructionId": "wi_123",
  "title": "Start-up Checklist",
  "machineId": "M-100",
  "publishedVersion": {
    "version": 3,
    "content": "Step-by-step markdown or structured content",
    "publishedAt": "2026-02-06T00:00:00.000Z"
  },
  "signatureRequirement": {
    "required": true,
    "meaning": "Completed By"
  }
}
```

### POST `/api/v1/work-instructions/:instructionId/signatures`
- Purpose: record Part 11 e-signature for published instruction version
- Request:

```json
{
  "method": "pin",
  "credential": "1234",
  "meaning": "Completed By",
  "deviceId": "tablet-a-03"
}
```

- Response `201`:

```json
{
  "signatureId": "sig_001",
  "documentType": "work_instruction",
  "documentId": "wi_123",
  "documentVersion": 3,
  "meaning": "Completed By",
  "signedAt": "2026-02-06T00:00:00.000Z"
}
```
- Errors:
  - `400 INVALID_SIGNATURE_MEANING`
  - `401 UNAUTHORIZED`
  - `401 REAUTH_FAILED`
  - `423 SIGNATURE_REAUTH_LOCKED`
  - `429 RATE_LIMITED`
  - `403 FORBIDDEN`
  - `409 NO_PUBLISHED_VERSION`

### GET `/api/v1/audit-events`
- Purpose: retrieve audit records by entity scope
- Query:
  - `entityType` (required)
  - `entityId` (required)
  - `action` (optional)
  - `from`, `to` (optional)
  - `limit` (default 50, max 500)
- Response `200`:

```json
{
  "items": [
    {
      "id": "aud_001",
      "entityType": "work_instruction",
      "entityId": "wi_123",
      "action": "signature.created",
      "actorUserId": "u_001",
      "occurredAt": "2026-02-06T00:00:00.000Z",
      "metadata": {
        "signatureId": "sig_001",
        "documentVersion": 3
      }
    }
  ]
}
```
- Errors: `401 UNAUTHORIZED`, `403 FORBIDDEN`, `404 ENTITY_NOT_FOUND`, `400 UNSUPPORTED_ENTITY_TYPE`

### POST `/api/v1/issues`
- Purpose: create issue from scan context (R1 thin slice)
- Request:

```json
{
  "machineId": "M-100",
  "category": "safety",
  "priority": "high",
  "title": "Guard loose",
  "description": "Observed loose guard on left side",
  "operationId": "497a77ba-061b-4fdc-bf13-09d04775f100"
}
```
- Response `201`:

```json
{
  "issueId": "iss_001",
  "status": "open",
  "createdAt": "2026-02-06T00:00:00.000Z",
  "notificationQueued": true,
  "notificationJobId": "issue-created-iss_001",
  "notificationDriver": "redis",
  "operationReplayed": false
}
```
- Idempotency behavior: replayed `operationId` returns `200` with existing `issueId` and `operationReplayed: true`.

### GET `/api/v1/issues`
- Purpose: list issues for a machine in scope
- Query:
  - `machineId` (required)
  - `status` (optional): `open | in_progress | resolved | closed`
  - `limit` (optional, default 50, max 200)
- Response `200`:

```json
{
  "items": [
    {
      "issueId": "iss_001",
      "machineId": "M-100",
      "category": "safety",
      "priority": "high",
      "title": "Guard loose",
      "description": "Observed loose guard on left side",
      "status": "open",
      "createdAt": "2026-02-06T00:00:00.000Z",
      "updatedAt": "2026-02-06T00:00:00.000Z",
      "resolvedAt": null,
      "reporter": {
        "id": "u_001",
        "displayName": "Operator One",
        "email": "operator1@factory.local"
      },
      "assignee": null,
      "resolvedBy": null
    }
  ]
}
```
- Errors: `401 UNAUTHORIZED`, `403 FORBIDDEN`, `404 MACHINE_NOT_FOUND`, `422 VALIDATION_ERROR`

### PATCH `/api/v1/issues/:issueId/assign`
- Purpose: assign issue to a scoped user
- Request:

```json
{
  "assigneeUserId": "u_001"
}
```
- Response `200`: issue summary including `assignee`
- Errors: `401 UNAUTHORIZED`, `403 FORBIDDEN`, `404 ISSUE_NOT_FOUND`, `404 ASSIGNEE_NOT_FOUND`, `409 ASSIGNEE_OUT_OF_SCOPE`

### PATCH `/api/v1/issues/:issueId/status`
- Purpose: update issue status with transition validation
- Request:

```json
{
  "status": "resolved",
  "note": "Fixed and verified",
  "operationId": "4b90d00b-e6b6-4491-83c3-feca7233f1bd"
}
```
- Response `200`: issue summary including `resolvedAt`, `resolvedBy`
- Idempotency behavior: replayed `operationId` returns `200` with existing issue state and `operationReplayed: true`.
- Errors: `401 UNAUTHORIZED`, `403 FORBIDDEN`, `404 ISSUE_NOT_FOUND`, `409 INVALID_STATUS_TRANSITION`

### GET `/api/v1/issues/:issueId/history`
- Purpose: retrieve assignment + status timeline for issue
- Response `200`:

```json
{
  "issueId": "iss_001",
  "assignments": [],
  "statusHistory": []
}
```
- Errors: `401 UNAUTHORIZED`, `403 FORBIDDEN`, `404 ISSUE_NOT_FOUND`

### GET `/api/v1/forms`
- Purpose: list active checklist templates for a machine in scope
- Query:
  - `machineId` (required)
  - `status` (optional): `active | archived`
  - `limit` (optional, default 25, max 100)
- Response `200`:

```json
{
  "items": [
    {
      "templateId": "frm_001",
      "machineId": "M-100",
      "title": "Start-up Safety Checklist",
      "description": "Critical checks before moving to production mode.",
      "status": "active",
      "createdAt": "2026-02-06T00:00:00.000Z",
      "fields": [
        {
          "fieldId": "fld_001",
          "key": "guard_secured",
          "label": "Guard secured",
          "type": "boolean",
          "required": true,
          "order": 1,
          "options": []
        }
      ],
      "latestSubmission": null
    }
  ]
}
```
- Errors: `401 UNAUTHORIZED`, `403 FORBIDDEN`, `404 MACHINE_NOT_FOUND`, `422 VALIDATION_ERROR`

### POST `/api/v1/forms/:templateId/submissions`
- Purpose: submit checklist values for an active template
- Request:

```json
{
  "machineId": "M-100",
  "operationId": "71f11b26-a2cf-4ad1-b8ca-71fd163d1000",
  "values": [
    { "key": "guard_secured", "value": true },
    { "key": "pressure_psi", "value": 82.5 },
    { "key": "startup_mode", "value": "production" }
  ]
}
```

- Response `201`:

```json
{
  "submissionId": "fs_001",
  "templateId": "frm_001",
  "machineId": "M-100",
  "status": "submitted",
  "createdAt": "2026-02-06T00:00:00.000Z",
  "valuesStored": 3,
  "operationReplayed": false
}
```
- Idempotency behavior: replayed `operationId` returns `200` with existing `submissionId` and `operationReplayed: true`.
- Errors:
  - `401 UNAUTHORIZED`
  - `403 FORBIDDEN`
  - `404 FORM_TEMPLATE_NOT_FOUND`
  - `409 MACHINE_MISMATCH`
  - `422 VALIDATION_ERROR` (`UNKNOWN_FIELD_KEY`, `MISSING_REQUIRED_FIELD`, `INVALID_FIELD_VALUE`)

### GET `/api/v1/feed`
- Purpose: list line-scoped feed posts
- Query:
  - `line` (optional)
  - `machineId` (optional)
  - `type` (optional): `announcement | call_for_help`
  - `limit` (optional, default 50, max 100)
- Response `200`:

```json
{
  "items": [
    {
      "postId": "fp_001",
      "type": "call_for_help",
      "line": "Line A",
      "machineId": "M-100",
      "title": "Need support at filler",
      "message": "Requesting supervisor assist for alignment check.",
      "createdAt": "2026-02-06T00:00:00.000Z",
      "author": {
        "id": "u_001",
        "displayName": "Operator One",
        "email": "operator1@factory.local"
      }
    }
  ]
}
```
- Errors: `401 UNAUTHORIZED`, `403 FORBIDDEN`, `404 MACHINE_NOT_FOUND`, `409 MACHINE_LINE_MISMATCH`, `422 VALIDATION_ERROR`

### POST `/api/v1/feed`
- Purpose: create a feed post (announcement or call-for-help)
- Request:

```json
{
  "type": "announcement",
  "line": "Line A",
  "machineId": "M-100",
  "title": "Line A kickoff",
  "message": "Shift kickoff starts at 14:00 in the line huddle area.",
  "operationId": "7ea25ff4-351b-4577-9dc3-c5ec5db4cbf2"
}
```
- Response `201`: same shape as feed item
- Idempotency behavior: replayed `operationId` returns `200` with existing `postId` and `operationReplayed: true`.
- Errors: `401 UNAUTHORIZED`, `403 FORBIDDEN`, `404 MACHINE_NOT_FOUND`, `409 MACHINE_LINE_MISMATCH`, `422 VALIDATION_ERROR`

## Versioning Rule
- Contract changes must be additive in v1.
- Breaking changes require v2 path and migration notes.
