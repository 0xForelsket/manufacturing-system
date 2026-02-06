# Part 11 Validation Pack (R1)

## Required Artifact Set
- URS: user requirements for regulated workflows
- FS: functional spec for signature, audit, and record controls
- DS: technical design with security and data integrity controls
- RTM: requirement -> test case traceability
- IQ: environment installation qualification
- OQ: operational qualification tests
- PQ: pilot line performance qualification tests
- Validation Summary Report with QA approval

## Template References
- `docs/validation/templates/URS_template.md`
- `docs/validation/templates/FS_DS_template.md`
- `docs/validation/templates/RTM_template.csv`
- `docs/validation/templates/IQ_template.md`
- `docs/validation/templates/OQ_template.md`
- `docs/validation/templates/PQ_template.md`
- `docs/validation/templates/Validation_Summary_template.md`

## Current Evidence Snapshot
- `docs/validation/evidence/R1_URS_v1_2026-02-06.md`
- `docs/validation/evidence/R1_FS_DS_v1_2026-02-06.md`
- `docs/validation/evidence/R1_RTM_v1_2026-02-06.csv`
- `docs/validation/evidence/R1_IQ_execution_2026-02-06.md`
- `docs/validation/evidence/R1_OQ_execution_2026-02-06.md`
- `docs/validation/evidence/R1_PQ_execution_2026-02-06.md`
- `docs/validation/evidence/R1_Validation_Summary_2026-02-06.md`

## Regulated Feature Inventory (R1)
- Instruction publication approval workflow
- Instruction acknowledgment signatures
- Signature manifestation in records and exports
- Audit trail for regulated create/update/sign actions
- Access control for regulated actions

## Test Evidence Rules
- Every test script stores executor, timestamp, expected result, actual result
- Failures require CAPA ticket and retest evidence
- Evidence is immutable after QA sign-off

## Go-Live Release Rule
- R1 cannot launch unless all Part 11 required tests pass and QA signs the validation summary.

## SOP Set (Minimum)
- Account provisioning/deprovisioning
- Shared-device session control
- E-signature policy
- Audit trail review frequency and ownership
- Record retention and retrieval
- Change control and revalidation trigger matrix
