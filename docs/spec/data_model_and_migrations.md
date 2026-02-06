# Data Model and Migration Spec (R1)

## Migration Strategy
- Use forward-only SQL migrations.
- Never edit already-applied migration files.
- Include rollback notes for each migration in release documentation.

## Core Entities (R1 Thin Slice)
- `users`: identity and role linkage
- `machines`: asset metadata
- `work_instructions`: instruction master
- `instruction_versions`: immutable version records
- `esignatures`: Part 11 signature events
- `audit_events`: append-only audit trail
- `issues`: initial issue capture
- `asset_codes`: QR mapping table

## Integrity Rules
- Signature must reference existing published instruction version.
- Audit event must be written within same transaction for regulated actions.
- Deleting instruction versions is prohibited.
- Status transitions for issues are constrained by state machine.

## Index Plan
- `audit_events(entity_type, entity_id, occurred_at desc)`
- `esignatures(document_type, document_id, signed_at desc)`
- `asset_codes(code_value unique)`
- `instruction_versions(work_instruction_id, version desc)`

## Seed Data Requirements
- One line, one workstation, one machine
- One operator user and one supervisor user
- One published instruction tied to machine
- One QR asset code mapping
