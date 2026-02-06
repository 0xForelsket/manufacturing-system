# IQ Template (Installation Qualification)

## Document Control
- IQ ID: `IQ-R1-2026-02-06`
- Environment: local validation stack
- Executor: Engineering Team
- Date: 2026-02-06

## Preconditions
- Infrastructure change ticket approved: N/A (local validation)
- Environment configuration baseline captured: Yes (`.env.example`, compose file)

## Installation Checks
| Step | Expected Result | Actual Result | Pass/Fail | Evidence |
|---|---|---|---|---|
| Verify Postgres service and version | Service available on configured port | Postgres accessible, migrations deployable | Pass | `docs/validation/evidence/R1_migrate_deploy_2026-02-06.log` |
| Verify Redis service and version | Service available and reachable | Redis reachable; queue integration test passes | Pass | `docs/validation/evidence/R1_test_redis_run_2026-02-06.log` |
| Verify MinIO service and health endpoint | Health endpoint returns success | `/minio/health/live` returned healthy in validation run | Pass | `docs/validation/evidence/R1_health_2026-02-06.json` + run logs |
| Verify API deployment starts successfully | API health endpoint returns success | `/api/v1/health` returned 200 | Pass | `docs/validation/evidence/R1_health_2026-02-06.json` |

## Deviations
- None

## Approval
- QA Sign-off: Pending
