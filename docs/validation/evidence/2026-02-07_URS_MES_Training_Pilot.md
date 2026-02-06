# URS — MES + Training Pilot (MT-206/MT-207)

## Document Control
- Document ID: URS-MES-TRN-2026-02-07
- Version: 1.0
- Author: Engineering
- QA Reviewer: TBD
- Approval Date: Pending QA approval

## Purpose
Define user and compliance requirements for the standalone MES + Training pilot release, including MT-206 escalation and MT-207 handover controls.

## In Scope
- MES execution and planning controls
- Exception escalation SLA policy and event tracking
- Shift handover lifecycle with unresolved-exception carry-forward
- Training instructions/signatures/publish/retraining and skills matrix
- Auth/session/RBAC/audit controls for regulated workflows

## User Requirements
| URS ID | Requirement | Priority | Rationale | Acceptance Criteria |
|---|---|---|---|---|
| URS-001 | System shall enforce authenticated access and line-scoped RBAC on protected MES/Training endpoints. | High | Prevent unauthorized access and cross-line data leakage. | Protected calls reject unauthorized requests; scoped users cannot access other-line records. |
| URS-002 | System shall require re-authentication for regulated signature events on work instructions. | High | Part 11 signature intent and non-repudiation. | Signature endpoint rejects invalid credential and records valid signatures with metadata. |
| URS-003 | Publishing a work instruction revision shall archive prior published version and create retraining assignments when enabled. | High | Controlled training lifecycle and retraining traceability. | Publish response includes archived count and retraining assignment totals. |
| URS-004 | MES exceptions shall compute SLA deadlines from line escalation policy and surface escalation state. | High | Time-bound response and supervisory visibility. | Exception payload includes ack/resolve due timestamps, escalation level, and escalation timestamps. |
| URS-005 | Overdue exceptions shall generate escalation events according to policy role chain and stop escalating once resolved. | High | Deterministic escalation behavior and auditability. | Escalation worker emits ordered escalation events and audit events; resolved exceptions do not escalate. |
| URS-006 | Shift handovers shall support draft, entry capture, signoff, and unresolved exception carry-forward at signoff. | High | Shift continuity and controlled accountability transfer. | Signed-off handover is locked; unresolved exceptions are auto-added when missing. |

## Regulatory Mapping
- 21 CFR Part 11 clauses addressed: 11.10(a), 11.10(d), 11.10(e), 11.10(g), 11.50(a), 11.70.
- Internal SOP references: SOP-VAL-001 (validation lifecycle), SOP-AUD-004 (audit trail review), SOP-TRN-002 (training control).

## Approvals
- Product Owner: Pending
- QA: Pending
- IT/Validation: Pending
