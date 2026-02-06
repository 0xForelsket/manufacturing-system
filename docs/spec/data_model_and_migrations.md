# Data Model and Migration Spec (Standalone MES + Training)

## Migration Strategy
- Forward-only SQL migrations.
- Never edit already-applied migration files.
- Domain removals are hard-delete migrations (no legacy feature flags).

## Core Entities

### Identity and Governance
- `User`, `UserScope`, `Session`
- `AuditEvent`

### Shared Manufacturing Context
- `Machine`

### Training
- `WorkInstruction`, `InstructionVersion`, `ESignature`
- `Skill`, `SkillAssignment`

### MES
- `WorkOrder`, `WorkOrderOperation`, `ProductionEvent`
- `DowntimeEvent`, `QualityCheck`, `Nonconformance`
- `MaterialLot`, `LotConsumption`
- `MesException`
- `ChangeoverStandard`, `ChangeoverRun`
- `MaintenanceWindow`, `PmTask`
- `IntegrationSyncJob`

## Removed Domain Tables
These tables were intentionally dropped during hard fork cleanup:
- `AssetCode`
- `Issue`, `IssueAssignment`, `IssueStatusHistory`
- `FormTemplate`, `FormField`, `FormSubmission`, `FormSubmissionValue`
- `FeedPost`, `HuddleCard`

## Integrity Rules
- Signature must reference an existing published instruction version.
- Instruction publish archives prior published version before new publish.
- Retraining assignments generated from publish must link via `triggeredByInstructionVersionId`.
- Audit events must be append-only and written in the same transaction for regulated actions.
- MES transition endpoints enforce explicit state machines and line-scope checks.

## Index Guidance
- Audit timeline: `AuditEvent(entityType, entityId, occurredAt desc)`
- Signature traceability: `ESignature(documentType, documentId, signedAt desc)`
- Instruction retrieval: `InstructionVersion(workInstructionId, status, version desc)`
- Skills matrix access: `SkillAssignment(line, assigneeUserId, status, updatedAt desc)`
- MES dispatch/planner access: indexes on line, machine, and schedule/status fields for work orders.
