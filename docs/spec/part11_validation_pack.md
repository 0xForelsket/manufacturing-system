# Part 11 Validation Pack (Standalone MES + Training)

## Required Artifact Set
- URS: user requirements for regulated workflows
- FS/DS: functional/design specification for signatures, training publish controls, audit
- RTM: requirements traceability matrix
- IQ/OQ/PQ scripts + execution evidence
- Validation summary report with QA approval

## Template References
- `docs/validation/templates/URS_template.md`
- `docs/validation/templates/FS_DS_template.md`
- `docs/validation/templates/RTM_template.csv`
- `docs/validation/templates/IQ_template.md`
- `docs/validation/templates/OQ_template.md`
- `docs/validation/templates/PQ_template.md`
- `docs/validation/templates/Validation_Summary_template.md`

## Current Scope Inventory
Regulated flows in this repo:
- Instruction signature capture with user re-authentication
- Instruction publish/version archive with retraining assignment generation
- Immutable audit trail query for Training + MES entities
- Session auth, RBAC, and scoped permissions

## Current Evidence Snapshot
- Hard-fork baseline command logs in `docs/validation/evidence/mes_fork_baseline_*.log`

## Test Evidence Rules
- Every script records executor, timestamp, expected result, actual result
- Failures require corrective action notes and retest evidence
- Signed-off evidence is immutable

## Go-Live Rule
- Pilot launch is blocked unless validation artifacts are complete and QA-approved for MES + Training scope.
