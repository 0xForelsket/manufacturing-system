# OQ Template (Operational Qualification)

## Document Control
- OQ ID: `OQ-R1-2026-02-06`
- Environment: local validation stack
- Executor: Engineering Team
- Date: 2026-02-06

## Test Matrix
| Test ID | Scenario | Expected Result | Actual Result | Pass/Fail | Evidence |
|---|---|---|---|---|---|
| OQ-001 | Auth required on protected endpoints | `401` without token | `401` observed (`missingAuthStatus`) | Pass | `docs/validation/evidence/R1_validation_run_2026-02-06.json` |
| OQ-002 | Scope-restricted asset access | Out-of-scope user denied | `403` observed (`outsiderScanStatus`) | Pass | `docs/validation/evidence/R1_validation_run_2026-02-06.json` |
| OQ-003 | E-signature re-authentication enforcement | Invalid credential fails; valid succeeds | Test suite passed for lockout + success flow | Pass | `docs/validation/evidence/R1_test_run_2026-02-06.log` |
| OQ-004 | Audit retrieval restricted to authorized roles | Operator denied; supervisor allowed | Operator `403`, supervisor reads audit | Pass | `docs/validation/evidence/R1_validation_run_2026-02-06.json` |
| OQ-005 | Issue creation queues notification job | Queue event emitted | `notificationDriver=redis`, audit enqueue event count 1 | Pass | `docs/validation/evidence/R1_validation_run_2026-02-06.json` |
| OQ-006 | Refresh token rotation | Old refresh token cannot be reused | `oldRefreshReuseStatus=401` | Pass | `docs/validation/evidence/R1_validation_run_2026-02-06.json` |
| OQ-007 | Login lockout after failures | Correct credentials blocked after threshold | `loginLockStatus=423` | Pass | `docs/validation/evidence/R1_validation_run_2026-02-06.json` |
| OQ-008 | Login rate limiting | Excess attempts throttled | `loginRateLimitStatus=429` | Pass | `docs/validation/evidence/R1_validation_run_2026-02-06.json` |

## Deviations
- None

## Approval
- QA Sign-off: Pending
