# R2 Skills Matrix API Contracts (Core)

## Conventions
- Base URL: `/api/v1`
- Auth: `Authorization: Bearer <access-token-jwt>`
- Content type: `application/json`
- Time format: ISO 8601 UTC

## Permissions
- `skill:read`
- `skill:manage`
- `skill:update_self`

Default role mapping:
- Operator: `skill:read`, `skill:update_self`
- Supervisor and above: `skill:read`, `skill:manage`

## Endpoints

### GET `/api/v1/skills`
- Purpose: list skill definitions for a line
- Query:
  - `line` (required)
  - `active` (optional)
  - `limit` (optional, default 50, max 100)
- Response `200`:

```json
{
  "items": [
    {
      "skillId": "skl_001",
      "key": "startup_safety_check",
      "name": "Startup Safety Check",
      "description": "Can perform startup guard/pressure checks independently.",
      "line": "Line A",
      "active": true,
      "createdAt": "2026-02-06T00:00:00.000Z",
      "createdBy": {
        "id": "u_002",
        "displayName": "Supervisor One",
        "email": "supervisor1@factory.local"
      }
    }
  ]
}
```
- Errors: `401 UNAUTHORIZED`, `403 FORBIDDEN`, `422 VALIDATION_ERROR`

### POST `/api/v1/skills`
- Purpose: create a line-scoped skill definition
- Request:

```json
{
  "key": "startup_safety_check",
  "name": "Startup Safety Check",
  "description": "Can perform startup guard/pressure checks independently.",
  "line": "Line A",
  "active": true
}
```
- Response `201`: same shape as skill item
- Errors: `401 UNAUTHORIZED`, `403 FORBIDDEN`, `409 SKILL_KEY_CONFLICT`, `422 VALIDATION_ERROR`

### GET `/api/v1/skills/assignments`
- Purpose: list skill assignments by line
- Query:
  - `line` (required)
  - `userId` (optional)
  - `status` (optional): `assigned | in_progress | completed`
  - `dueBefore` (optional, ISO datetime)
  - `dueAfter` (optional, ISO datetime)
  - `sort` (optional): `createdAt | dueAt` (default `createdAt`)
  - `limit` (optional, default 100, max 200)
- Behavior:
  - Non-managers can only view their own assignments.
- Response `200`:

```json
{
  "items": [
    {
      "assignmentId": "ska_001",
      "line": "Line A",
      "status": "assigned",
      "dueAt": "2026-02-13T00:00:00.000Z",
      "completedAt": null,
      "note": "Complete before next week start.",
      "assignedAt": "2026-02-06T00:00:00.000Z",
      "updatedAt": "2026-02-06T00:00:00.000Z",
      "triggeredByInstructionVersionId": "iv_004",
      "skill": {
        "skillId": "skl_001",
        "key": "startup_safety_check",
        "name": "Startup Safety Check",
        "description": "Can perform startup guard/pressure checks independently.",
        "active": true
      },
      "assignee": {
        "id": "u_001",
        "displayName": "Operator One",
        "email": "operator1@factory.local"
      },
      "assignedBy": {
        "id": "u_002",
        "displayName": "Supervisor One",
        "email": "supervisor1@factory.local"
      },
      "completedBy": null
    }
  ]
}
```
- Errors: `401 UNAUTHORIZED`, `403 FORBIDDEN`, `422 VALIDATION_ERROR`

### POST `/api/v1/skills/assignments`
- Purpose: assign a skill to a user in scope
- Request:

```json
{
  "skillId": "skl_001",
  "assigneeUserId": "u_001",
  "line": "Line A",
  "dueAt": "2026-02-13T00:00:00.000Z",
  "note": "Complete before next week start."
}
```
- Response `201`: same shape as assignment item
- Errors:
  - `401 UNAUTHORIZED`
  - `403 FORBIDDEN`
  - `404 SKILL_NOT_FOUND`
  - `404 ASSIGNEE_NOT_FOUND`
  - `409 SKILL_LINE_MISMATCH`
  - `409 ASSIGNEE_OUT_OF_SCOPE`
  - `422 VALIDATION_ERROR`

### PATCH `/api/v1/skills/assignments/:assignmentId/status`
- Purpose: update assignment state (`assigned -> in_progress -> completed`)
- Request:

```json
{
  "status": "completed",
  "note": "Completed with supervisor observation."
}
```
- Behavior:
  - Managers may update in-scope assignments.
  - Operators may update only their own assignments.
- Response `200`: same shape as assignment item
- Errors:
  - `401 UNAUTHORIZED`
  - `403 FORBIDDEN`
  - `404 ASSIGNMENT_NOT_FOUND`
  - `409 INVALID_STATUS_TRANSITION`
  - `422 VALIDATION_ERROR`

### GET `/api/v1/skills/matrix`
- Purpose: retrieve line skills matrix (skills x users x latest assignment status)
- Query:
  - `line` (required)
  - `includeInactive` (optional, default `false`)
- Response `200`:

```json
{
  "line": "Line A",
  "skills": [
    {
      "skillId": "skl_001",
      "key": "startup_safety_check",
      "name": "Startup Safety Check",
      "description": "Can perform startup guard/pressure checks independently.",
      "active": true
    }
  ],
  "users": [
    {
      "id": "u_001",
      "displayName": "Operator One",
      "email": "operator1@factory.local"
    }
  ],
  "cells": [
    {
      "assignmentId": "ska_001",
      "userId": "u_001",
      "skillId": "skl_001",
      "status": "completed",
      "dueAt": "2026-02-13T00:00:00.000Z",
      "completedAt": "2026-02-06T00:00:00.000Z",
      "assignedAt": "2026-02-06T00:00:00.000Z"
    }
  ],
  "summary": [
    {
      "userId": "u_001",
      "assigned": 0,
      "inProgress": 0,
      "completed": 1
    }
  ]
}
```
- Errors: `401 UNAUTHORIZED`, `403 FORBIDDEN`, `422 VALIDATION_ERROR`
