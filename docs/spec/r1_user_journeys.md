# R1 User Journeys and Acceptance Criteria

## Scope
This document defines exact R1 journeys for pilot go-live (one line, 20-50 users).

## Journey 1: Operator scans asset and opens current instruction

### Actor
- Operator on shared tablet

### Preconditions
- Operator authenticated with badge/PIN
- Asset QR code exists and maps to machine/workstation
- At least one published instruction exists for the asset

### Main Flow
1. Operator taps `Scan`.
2. Operator scans QR code on machine/workstation.
3. System resolves `/scan/code/{code_value}` (or `/scan/{asset_type}/{asset_id}` for deep links) and loads contextual page.
4. System displays current published instruction for the asset.
5. Operator opens instruction details.

### Acceptance Criteria
- QR resolution completes in <= 2 seconds on local Wi-Fi.
- Context page shows asset metadata and published instruction list.
- If multiple instructions are active, latest approved version is marked `Current`.
- If no active instruction exists, show explicit empty state and `Report Issue` quick action.

## Journey 2: Operator acknowledges instruction with compliant e-signature

### Actor
- Operator

### Preconditions
- Operator is viewing a published instruction version
- Signature workflow for instruction acknowledgment is enabled

### Main Flow
1. Operator taps `Acknowledge and Sign`.
2. System prompts for re-authentication (PIN or password).
3. Operator confirms signature meaning `Completed By`.
4. System records signature and audit event.
5. System returns signed state with signer name, timestamp, and meaning.

### Acceptance Criteria
- Signature record includes: signer identity, meaning, method, document type/id/version, timestamp, device id, IP.
- Signature cannot be submitted without re-authentication.
- Any edit to signed instruction version is blocked; new version required.
- Signature manifestation appears in UI and export payload.

## Journey 3: Supervisor reviews traceable audit trail

### Actor
- Supervisor

### Preconditions
- At least one signature and one issue-related action exist

### Main Flow
1. Supervisor opens `Audit` view from instruction or issue context.
2. System lists time-stamped events sorted descending.
3. Supervisor filters by entity and action type.
4. Supervisor exports audit records for review.

### Acceptance Criteria
- Audit records are append-only and immutable.
- Filters support entity type, entity id, actor, action, and date range.
- Export contains complete and accurate copies for selected criteria.
- Unauthorized users cannot access audit records outside scope.

## Journey 4: Operator reports issue directly from scan context

### Actor
- Operator

### Preconditions
- Operator authenticated and scan context loaded

### Main Flow
1. Operator taps `Report Issue` from scan page.
2. Form pre-fills asset context.
3. Operator enters category, priority, description, and optional photo.
4. System creates issue and initial audit event.
5. Assigned supervisor is notified.

### Acceptance Criteria
- Asset context auto-populates and is not editable by operator.
- Issue appears in issue list with status `Open`.
- SLA timer starts at creation timestamp.
- Notification dispatch is queued and traceable.

## Journey 6: Supervisor assigns and resolves issue

### Actor
- Supervisor

### Preconditions
- Supervisor authenticated with line scope access
- At least one open issue exists

### Main Flow
1. Supervisor opens issue list from scan context.
2. Supervisor assigns issue to scoped user.
3. Supervisor updates status (`in_progress` then `resolved`/`closed`).
4. System records assignment event, status history, and audit events.

### Acceptance Criteria
- Assignment fails for users outside line scope.
- Invalid status transitions are rejected with explicit error.
- Issue list shows assignee, resolution metadata, and latest status.
- Issue history endpoint returns assignment + status timeline.

## Journey 5: Operator or supervisor posts factory feed update

### Actor
- Operator or Supervisor

### Preconditions
- Actor authenticated with line scope access

### Main Flow
1. Actor opens `Feed`.
2. Actor selects post type (`announcement` or `call_for_help`) and line context.
3. Actor enters title/message and submits post.
4. System stores post and audit event.
5. Feed stream refreshes with new post at top.

### Acceptance Criteria
- Post is only visible to users with valid scope for the post line.
- `call_for_help` posts are visually distinct from announcements.
- Feed records include author identity, line, optional machine, and timestamp.
- Audit trail records immutable `feed.post_created` event.

## Non-Functional Criteria for R1 Journeys
- Offline queue enabled for issue creation and form submission.
- Offline replay is idempotent via `operationId` on queued writes.
- 99% queued operations sync within 15 minutes of reconnect.
- 0 acknowledged operations lost.
- P95 API latency <= 400 ms for core read APIs in pilot conditions.
