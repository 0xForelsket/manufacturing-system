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

## Work Item Status

| Status | ID | Task | Depends On | Evidence / Notes |
|---|---|---|---|---|
| [x] | MT-201 | Skills matrix core API + RBAC | hard-fork complete | `src/routes/skills.ts`, `tests/post-r1-skills.test.ts` |
| [x] | MT-202 | Instruction publish + retraining assignments | MT-201 | `src/routes/work-instructions.ts`, `tests/post-r1-retraining.test.ts` |
| [x] | MT-203 | MES KPI/control deck contract | hard-fork complete | `src/routes/mes.ts`, `tests/post-r1-mes-kpi.test.ts` |
| [x] | MT-204 | MES execution domain (work orders, quality, traceability, dispatch) | MT-203 | `docs/spec/r25_mes_execution_api_contracts.md`, `tests/post-r25-mes-full.test.ts` |
| [x] | MT-205 | MES planner enterprise hardening (exceptions, changeover, maintenance) | MT-204 | `docs/backlog/r27_mes_enterprise_nice_to_haves.md`, planner e2e coverage |
| [x] | MT-206 | Exception escalation SLA engine (rule-driven) | MT-205 | `src/routes/mes.ts`, `src/services/mes-exception-escalation-service.ts`, `src/workers/mes-exception-escalation-worker.ts` |
| [x] | MT-207 | Shift handover logbook workflow (MES) | MT-205 | `src/routes/mes.ts`, `tests/e2e/r28-handover-logbook.spec.ts` |

## Guardrails
- Removed modules (`scan`, `issues`, `forms`, `feed`, `huddle`) remain out of scope.
- New work must stay inside `/mes`, `/training`, auth/session/RBAC/audit foundations, or required shared infrastructure.
