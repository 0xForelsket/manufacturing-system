# MES + Training Dependency Checklist (Milestones A/B)

Use this tracker to sequence pilot-readiness and enterprise MES backlog work after the hard fork.

## Status Legend
- `[x]` Done
- `[-]` In Progress
- `[ ]` Not Started
- `[!]` Blocked

## Milestone Order (Locked)

| Sequence | Milestone | Scope | Exit Gate |
|---|---|---|---|
| 1 | Milestone A | OpenAPI contract hardening + validation evidence refresh | OpenAPI lint passes and dated validation pack artifacts are published under `docs/validation/evidence/` |
| 2 | Milestone B | MT-206 exception escalation + MT-207 shift handover logbook | Backend/UI/tests/docs complete and full validation matrix is green |
| 3 | Milestone C | Pilot ops hardening + UAT bundle | Readiness/metrics/worker supervision are live, ops runbooks are documented, and UAT + go/no-go artifacts are in evidence |
| 4 | Milestone D | R2.9 user nice-to-have suite (A-E) | Training/MES niceties are live with OpenAPI + docs + integration/e2e validation passing |

## Milestone A Acceptance Criteria
- [x] `openapi/r1-thin-slice.yaml` includes schema-complete contracts for auth, audit, training, and pilot-critical MES endpoints (kpis, work orders, dispatch, exceptions, planner controls).
- [x] OpenAPI lint command exists in tooling (`bun run openapi:lint`) and passes.
- [x] Dated URS/FS-DS/RTM/IQ/OQ/PQ/Validation Summary artifacts exist under `docs/validation/evidence/`.
- [x] Final validation command logs for `test`, `build`, `web:lint`, `web:build`, and `test:e2e` are recorded under `docs/validation/evidence/`.

## Milestone B Acceptance Criteria
- [x] MT-206 data model, APIs, and worker are implemented:
  - `ExceptionEscalationPolicy` and `ExceptionEscalationEvent`
  - SLA metadata on `MesException`
  - `worker:mes-escalations` runtime path
- [x] MT-207 data model and APIs are implemented:
  - `ShiftHandover` and `ShiftHandoverEntry`
  - handover create/list/current/detail/entry/signoff routes
  - unresolved-exception carry-forward on signoff
- [x] MES UI surfaces escalation and handover controls in planner/deck/tablet workflows.
- [x] Automated coverage includes integration, worker, and e2e scenarios for escalation + handover.

## Milestone C Acceptance Criteria
- [x] Ops surfaces are implemented:
  - `GET /health/ready`
  - `GET /metrics`
  - structured request/error logging with request correlation id
- [x] Worker supervision is persisted and integrated for `mes-escalations` heartbeat lifecycle.
- [x] Ops documentation is published:
  - `docs/ops/pilot_operations_runbook.md`
  - `docs/ops/monitoring_and_alert_thresholds.md`
- [x] UAT + go/no-go templates/evidence placeholders exist:
  - `docs/validation/templates/UAT_Execution_template.md`
  - `docs/validation/templates/Go_No_Go_Record_template.md`
  - `docs/validation/evidence/2026-02-07_UAT_Execution.md`
  - `docs/validation/evidence/2026-02-07_Go_No_Go_Record.md`
- [x] Validation logs for this slice are captured:
  - `docs/validation/evidence/2026-02-07_ops_bundle_test.log`
  - `docs/validation/evidence/2026-02-07_ops_bundle_build.log`
  - `docs/validation/evidence/2026-02-07_ops_bundle_openapi_lint.log`
  - `docs/validation/evidence/2026-02-07_ops_bundle_web_lint.log`
  - `docs/validation/evidence/2026-02-07_ops_bundle_web_build.log`
  - `docs/validation/evidence/2026-02-07_ops_bundle_test_e2e.log`
  - `docs/validation/evidence/2026-02-07_ops_bundle_ops_smoke.log`

## Milestone D Acceptance Criteria
- [x] Training niceties shipped:
  - instruction versions timeline endpoint
  - instruction diff endpoint
  - publish `changeSummary` + `diffSummary`
  - due-window assignment filters in skills assignments
- [x] MES exception inbox niceties shipped:
  - owner assignment
  - snooze/clear snooze
  - saved filters (server-side preferences)
  - bulk acknowledge/resolve with per-item result payload
- [x] Planner/handover niceties shipped:
  - planner templates CRUD
  - bulk reschedule with `dryRun`
  - handover templates CRUD
  - handover print summary endpoint
- [x] Personal productivity shipped:
  - `/mes/my-work` aggregation endpoint
  - dashboard preference persistence for `/mes` panel layout
- [x] OpenAPI contracts, integration tests, and e2e flows are updated for the A-E suite.

## Work Item Status

| Status | ID | Task | Depends On | Evidence / Notes |
|---|---|---|---|---|
| [x] | MT-201 | Skills matrix core API + RBAC | hard-fork complete | `src/routes/skills.ts`, `tests/post-r1-skills.test.ts` |
| [x] | MT-202 | Instruction publish + retraining assignments | MT-201 | `src/routes/work-instructions.ts`, `tests/post-r1-retraining.test.ts` |
| [x] | MT-203 | MES KPI/control deck contract | hard-fork complete | `src/routes/mes/kpi.routes.ts`, `tests/post-r1-mes-kpi.test.ts` |
| [x] | MT-204 | MES execution domain (work orders, quality, traceability, dispatch) | MT-203 | `docs/spec/r25_mes_execution_api_contracts.md`, `tests/post-r25-mes-full.test.ts` |
| [x] | MT-205 | MES planner enterprise hardening (exceptions, changeover, maintenance) | MT-204 | `docs/backlog/r27_mes_enterprise_nice_to_haves.md`, planner e2e coverage |
| [x] | MT-206 | Exception escalation SLA engine (rule-driven) | MT-205 | `src/routes/mes/exceptions.routes.ts`, `src/services/mes-exception-escalation-service.ts`, `src/workers/mes-exception-escalation-worker.ts` |
| [x] | MT-207 | Shift handover logbook workflow (MES) | MT-205 | `src/routes/mes/handovers.routes.ts`, `tests/e2e/r28-handover-logbook.spec.ts` |
| [x] | MT-208 | Pilot ops hardening + UAT/go-no-go bundle | MT-206, MT-207 | readiness/metrics endpoints, worker heartbeat model, ops runbooks, UAT/go-no-go templates/evidence |
| [x] | MT-209 | R2.9 user nice-to-have suite (A-E) | MT-208 | training versions/diff/publish summary, exception QoL bulk actions, planner+handover templates, `/mes/my-work`, persisted preferences |

## Guardrails
- Removed modules (`scan`, `issues`, `forms`, `feed`, `huddle`) remain out of scope.
- New work must stay inside `/mes`, `/training`, auth/session/RBAC/audit foundations, or required shared infrastructure.
