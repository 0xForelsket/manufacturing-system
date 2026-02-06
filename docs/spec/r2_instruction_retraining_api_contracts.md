# R2 Instruction Retraining API Contracts

## Conventions
- Base URL: `/api/v1`
- Auth: `Authorization: Bearer <access-token-jwt>`
- Content type: `application/json`
- Time format: ISO 8601 UTC

## Permissions
- `work_instruction:manage` required
- Default roles: Supervisor and above

## Endpoints

### POST `/api/v1/work-instructions/:instructionId/publish`
- Purpose: republish controlled instruction content as a new published version and optionally issue retraining assignments
- Request:

```json
{
  "content": {
    "steps": [
      { "order": 1, "text": "Verify guard position and lock before startup." },
      { "order": 2, "text": "Confirm pressure range with calibrated gauge." }
    ]
  },
  "assignRetraining": true,
  "dueInDays": 14
}
```

- Response `201`:

```json
{
  "instructionId": "wi_123",
  "versionId": "iv_004",
  "version": 4,
  "publishedAt": "2026-02-06T00:00:00.000Z",
  "archivedVersions": 1,
  "retraining": {
    "enabled": true,
    "dueAt": "2026-02-20T00:00:00.000Z",
    "assignmentsCreated": 2,
    "skillId": "skl_001"
  }
}
```

- Behavior:
  - Existing published versions are archived.
  - A new published version is created with incremented `version`.
  - If `assignRetraining=true`, retraining assignments are created for line-scoped `operator`, `supervisor`, and `department_manager` users.
  - Assignments are linked to the triggering instruction version via `triggeredByInstructionVersionId`.

- Errors:
  - `401 UNAUTHORIZED`
  - `403 FORBIDDEN`
  - `404 INSTRUCTION_NOT_FOUND`
  - `422 VALIDATION_ERROR`
