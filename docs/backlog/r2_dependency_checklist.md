# MES + Training Expansion Checklist

Use this tracker for post-hard-fork enhancement work that stays inside MES + Training scope.

## Status Legend
- `[x]` Done
- `[-]` In Progress
- `[ ]` Not Started
- `[!]` Blocked

## Checklist

| Status | ID | Task | Depends On | Evidence / Notes |
|---|---|---|---|---|
| [x] | MT-201 | Skills matrix core API + RBAC | hard-fork complete | `src/routes/skills.ts`, `tests/post-r1-skills.test.ts` |
| [x] | MT-202 | Instruction publish + retraining assignments | MT-201 | `src/routes/work-instructions.ts`, `tests/post-r1-retraining.test.ts` |
| [x] | MT-203 | MES KPI/control deck contract | hard-fork complete | `src/routes/mes.ts`, `tests/post-r1-mes-kpi.test.ts` |
| [x] | MT-204 | MES execution domain (work orders, quality, traceability, dispatch) | MT-203 | `docs/spec/r25_mes_execution_api_contracts.md`, `tests/post-r25-mes-full.test.ts` |
| [x] | MT-205 | MES planner enterprise hardening (exceptions, changeover, maintenance) | MT-204 | `docs/backlog/r27_mes_enterprise_nice_to_haves.md`, e2e planner tests |
| [ ] | MT-206 | Exception escalation SLA engine (rule-driven) | MT-205 | keep in MES scope only |
| [ ] | MT-207 | Shift handover logbook workflow (MES) | MT-205 | keep in MES scope only |

## Active Notes
- Removed modules (scan/issues/forms/feed/huddle) are out of scope and should not receive new backlog items.
