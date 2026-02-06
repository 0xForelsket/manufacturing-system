# Standalone MES + Training User Journeys

## Scope
This document defines pilot-critical user journeys for the standalone MES application with Training.

## Journey 1: Operator logs in and lands on MES control deck

### Actor
- Operator

### Preconditions
- Operator account active
- Line scope assigned

### Main Flow
1. Operator logs in from shared tablet/web client.
2. System issues access/refresh tokens.
3. UI redirects to `/mes`.
4. Operator sees KPI/dispatch summary for scoped line.

### Acceptance Criteria
- Login failures enforce lockout/rate-limit policy.
- Post-login landing route is always `/mes`.
- Out-of-scope line data is not visible.

## Journey 2: Operator executes from MES tablet view

### Actor
- Operator

### Preconditions
- Active work order exists for line/machine

### Main Flow
1. Operator opens `/mes/tablet`.
2. Operator starts/completes operation-level actions.
3. System records execution events.
4. Audit records are captured for regulated transitions.

### Acceptance Criteria
- Operator can execute only scoped line actions.
- Invalid state transitions are rejected with explicit errors.
- Execution actions are visible in subsequent reads.

## Journey 3: Planner manages sequence on MES planner

### Actor
- Planner/Supervisor

### Preconditions
- Planner has `mes:plan` scope

### Main Flow
1. Planner opens `/mes/planner`.
2. Planner adjusts schedule/changeover/maintenance planning.
3. System validates lockouts and conflicts.
4. Planner confirms updated schedule.

### Acceptance Criteria
- Planner-only actions require `mes:plan`.
- Lockout conflicts return clear `409` responses.
- Planner board reflects updated schedule state.

## Journey 4: Operator completes instruction signature

### Actor
- Operator

### Preconditions
- Published instruction exists for scoped line

### Main Flow
1. Operator opens `/training` and selects instruction.
2. Operator signs on instruction detail page.
3. System enforces re-authentication credential check.
4. Signature and audit events are persisted.

### Acceptance Criteria
- Signature requires valid re-auth.
- Signature captures meaning, method, signer, version, and timestamp.
- Failed re-auth attempts follow lockout policy.

## Journey 5: Supervisor publishes instruction and triggers retraining

### Actor
- Supervisor/Manager

### Preconditions
- User has `work_instruction:manage`

### Main Flow
1. Supervisor opens instruction detail.
2. Supervisor publishes a new instruction version.
3. System archives prior published version.
4. System creates retraining skill assignments for scoped users.

### Acceptance Criteria
- Publish increments version and records publish audit event.
- Retraining assignments are linked to triggering instruction version.
- Skills matrix reflects new assignment load.

## Journey 6: Supervisor audits MES and Training records

### Actor
- Supervisor/Manager with `audit:read`

### Preconditions
- Relevant MES and Training actions have occurred

### Main Flow
1. Supervisor opens `/audit`.
2. Supervisor filters by entity type/entity id/action/time range.
3. Supervisor reviews immutable event history.

### Acceptance Criteria
- Audit view enforces scope restrictions.
- Audit records include actor, action, entity, metadata, and timestamp.
- Unsupported entity types are rejected.
