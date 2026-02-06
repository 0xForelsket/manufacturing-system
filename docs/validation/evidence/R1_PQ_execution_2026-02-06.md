# PQ Template (Performance Qualification)

## Document Control
- PQ ID: `PQ-R1-2026-02-06`
- Pilot Line: Simulated Line A (`M-100` asset)
- Executor: Engineering Team
- Date: 2026-02-06

## Real-Use Scenarios
| Test ID | Scenario | Success Criteria | Result | Pass/Fail | Evidence |
|---|---|---|---|---|---|
| PQ-001 | Operator scan -> instruction -> signature flow | End-to-end completion and signature ID generated | Completed; signature generated | Pass | `docs/validation/evidence/R1_validation_run_2026-02-06.json` |
| PQ-002 | Supervisor audit review workflow | Complete record retrievable with filters | `issue.created` and `issue.notification_enqueued` found | Pass | `docs/validation/evidence/R1_validation_run_2026-02-06.json` |
| PQ-003 | Issue creation under live shift conditions | Issue + queue event produced | Issue created; queue driver redis; enqueue event observed | Pass | `docs/validation/evidence/R1_validation_run_2026-02-06.json` |

## Pilot Metrics
- Weekly active users: Not measured in this local validation cycle
- Median form completion delta vs baseline: Not measured in this local validation cycle
- Queue enqueue success rate: 100% in this run sample

## Approval
- Production Owner: Pending
- QA Sign-off: Pending
