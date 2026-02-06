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

### GET `/api/v1/work-instructions/:instructionId/versions`
- Purpose: list revision timeline for an instruction (latest first)
- Query:
  - `limit` (optional, default 25)
- Response `200`:

```json
{
  "instructionId": "wi_123",
  "line": "Line A",
  "items": [
    {
      "version": 4,
      "status": "published",
      "publishedAt": "2026-02-07T02:00:00.000Z",
      "createdAt": "2026-02-07T02:00:00.000Z",
      "changeSummary": "Added torque verification before startup."
    }
  ]
}
```

### GET `/api/v1/work-instructions/:instructionId/versions/:version/diff`
- Purpose: compare a target revision against `baseVersion`
- Query:
  - `baseVersion` (optional): `previous` (default) or explicit version number
- Response `200`:

```json
{
  "instructionId": "wi_123",
  "baseVersion": { "version": 3, "status": "archived", "publishedAt": "2026-02-06T00:00:00.000Z" },
  "targetVersion": { "version": 4, "status": "published", "publishedAt": "2026-02-07T02:00:00.000Z" },
  "summary": { "changedPaths": 2 },
  "changes": [
    { "path": "$.steps[2].text", "type": "changed", "before": "Run test cycle", "after": "Run test cycle and verify output" }
  ]
}
```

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
  "dueInDays": 14,
  "changeSummary": "Updated guard lock wording and pressure check guidance."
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
  "changeSummary": "Updated guard lock wording and pressure check guidance.",
  "diffSummary": {
    "baseVersion": 3,
    "targetVersion": 4,
    "changedPaths": 2
  },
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
  - `changeSummary` is stored on the new version when provided.
  - Diff metadata is returned as `diffSummary` for publish-review confirmation.
  - If `assignRetraining=true`, retraining assignments are created for line-scoped `operator`, `supervisor`, and `department_manager` users.
  - Assignments are linked to the triggering instruction version via `triggeredByInstructionVersionId`.

- Errors:
  - `401 UNAUTHORIZED`
  - `403 FORBIDDEN`
  - `404 INSTRUCTION_NOT_FOUND`
  - `422 VALIDATION_ERROR`
