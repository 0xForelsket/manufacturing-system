# R2.7 MES Enterprise Track

This tracker now reflects the closed MT-206/MT-207 delivery and the milestone dependency order used for pilot readiness.

## Status Legend
- `[x]` Done
- `[-]` In Progress
- `[ ]` Not Started
- `[!]` Blocked

## Dependency Order
1. Milestone A: Contract + validation hardening.
2. Milestone B: Rule-driven escalation and shift handover logbook.

No Milestone B work should bypass Milestone A acceptance gates.

## Checklist

| Status | ID | Task | Depends On | Notes |
|---|---|---|---|---|
| [x] | R2.7-001 | Advanced scheduling metadata + conflict visibility | R2.5-005 | `WorkOrder` scheduling fields plus dispatch conflict/late signals |
| [x] | R2.7-002 | Exception inbox workflow (raise/ack/resolve) | R2.5-002, R2.5-003 | `MesException` and `/mes/exceptions*` APIs in deck/tablet/planner |
| [x] | R2.7-003 | Planner calendar board (time-grid + drag/drop resequencing) | R2.7-001 | `/mes/planner` time-grid and planner interactions |
| [x] | R2.7-004 | Changeover standards + setup loss tracking | R2.7-001 | `ChangeoverStandard` + `ChangeoverRun` models, APIs, planner controls |
| [x] | R2.7-005 | Maintenance windows and PM lockouts | R2.7-001 | planner lockout enforcement + `/mes/maintenance-windows` + `/mes/pm-tasks` |
| [x] | R2.7-006 | Rule-driven exception escalation (SLA + alerts) | R2.7-002 | line policy APIs, escalation event feed, SLA fields, escalation worker |
| [x] | R2.7-007 | Shift handover and digital shift logbook | R2.7-002 | structured handover APIs/UI with unresolved exception carry-forward |

## Done Criteria (R2.7-006)
- Policy read/upsert endpoints: `/mes/exception-escalation-policy`.
- Escalation event list endpoint: `/mes/exceptions/escalations`.
- SLA metadata on exception payloads: `ackDueAt`, `resolveDueAt`, `escalationLevel`, `lastEscalatedAt`.
- Periodic escalation worker with audit emission (`mes.exception_escalated`).

## Done Criteria (R2.7-007)
- Handover APIs:
  - `POST /mes/handovers`
  - `GET /mes/handovers/current`
  - `GET /mes/handovers`
  - `GET /mes/handovers/:handoverId`
  - `POST /mes/handovers/:handoverId/entries`
  - `POST /mes/handovers/:handoverId/signoff`
- Signoff auto-carries unresolved line exceptions into entries.
- Planner UI includes handover workspace and signoff controls.
- Integration/e2e coverage validates create-entry-signoff lifecycle.
