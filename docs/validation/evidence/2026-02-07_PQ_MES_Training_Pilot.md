# PQ — MES + Training Pilot

## Document Control
- PQ ID: PQ-MES-TRN-2026-02-07
- Pilot Line: Line A
- Executor: Engineering
- Date: 2026-02-07

## Real-Use Scenarios
| Test ID | Scenario | Success Criteria | Result | Pass/Fail | Evidence |
|---|---|---|---|---|---|
| PQ-001 | Operator MES login -> control deck -> tablet execution | User lands on `/mes`, dashboard and tablet workflows load | Passed | Pass | `tests/e2e/r2-mes-kpi.spec.ts`, `tests/e2e/r25-mes-tablet.spec.ts` |
| PQ-002 | Supervisor planner escalation workflow | Policy can be updated and SLA badges visible on control deck | Passed | Pass | `tests/e2e/r28-exception-escalation.spec.ts` |
| PQ-003 | Supervisor handover workflow | Draft -> entry -> signoff completes with expected status transition | Passed | Pass | `tests/e2e/r28-handover-logbook.spec.ts` |
| PQ-004 | Training publish and retraining progression | Instruction publish generates retraining assignments; skills progression remains functional | Passed | Pass | `tests/e2e/training-workflows.spec.ts`, `tests/post-r1-skills.test.ts` |

## Pilot Metrics
- Weekly active users: Pending pilot telemetry
- MES execution completion delta vs baseline: Pending pilot telemetry
- Training assignment completion rate: Pending pilot telemetry

## Approval
- Production Owner: Pending
- QA Sign-off: Pending
