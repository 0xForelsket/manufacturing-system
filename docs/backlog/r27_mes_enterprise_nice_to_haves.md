# R2.7 MES Enterprise Nice-to-Haves

Use this tracker for post-R2.5 hardening focused on enterprise-grade planning and exception operations.

## Status Legend
- `[x]` Done
- `[-]` In Progress
- `[ ]` Not Started
- `[!]` Blocked

## Checklist

| Status | ID | Task | Depends On | Notes |
|---|---|---|---|---|
| [x] | R2.7-001 | Advanced scheduling metadata + conflict visibility | R2.5-005 | `WorkOrder` now carries `priority`, `plannedDurationMinutes`, `scheduledEndAt`, `dueAt`, `schedulerNote`; dispatch board returns late/conflict indicators |
| [x] | R2.7-002 | Exception inbox workflow (raise/ack/resolve) | R2.5-002, R2.5-003 | `MesException` model + `/mes/exceptions*` endpoints + control deck/tablet exception UI |
| [x] | R2.7-003 | Planner calendar board (time-grid + drag/drop resequencing) | R2.7-001 | New `/mes/planner` route with drag/drop slot scheduling and planner-focused timeline board |
| [x] | R2.7-004 | Changeover standards + setup loss tracking | R2.7-001 | `ChangeoverStandard` + `ChangeoverRun` models, APIs, planner UI, and loss summary rollup |
| [x] | R2.7-005 | Maintenance windows and PM lockouts | R2.7-001 | Added maintenance-window + PM task APIs and planner lockout enforcement in scheduling |
| [ ] | R2.7-006 | Rule-driven exception escalation (SLA + notifications) | R2.7-002 | Escalation timers, on-call routing, unresolved exception alerts |
| [ ] | R2.7-007 | Shift handover and digital shift logbook | R2.7-002 | Structured handover notes, unresolved carryover exceptions, sign-off |

## Key Gaps Still Open
- No SLA/escalation engine to auto-route unacknowledged exceptions.
- No structured shift handover log with exception carry-forward and sign-off.
