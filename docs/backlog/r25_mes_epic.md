# R2.5 Full MES Epic

Use this tracker for the full in-app MES scope (scope expansion beyond R2 adapter/dashboard work).

## Status Legend
- `[x]` Done
- `[-]` In Progress
- `[ ]` Not Started
- `[!]` Blocked

## Epic Checklist

| Status | ID | Task | Depends On | Notes |
|---|---|---|---|---|
| [x] | R2.5-001 | MES core execution model (work orders, operations, production events) | R2-004 | `WorkOrder`, `WorkOrderOperation`, `ProductionEvent` models + `/mes/work-orders*` and `/mes/work-orders/:id/events` |
| [x] | R2.5-002 | Downtime + OEE engine | R2.5-001 | `DowntimeEvent` model + `/mes/downtime-events*` + `/mes/oee/summary` |
| [x] | R2.5-003 | Quality workflows (checks, nonconformance, dispositions) | R2.5-001 | `QualityCheck`, `Nonconformance` models + `/mes/quality-checks*` + `/mes/nonconformances*` |
| [x] | R2.5-004 | Traceability/genealogy and e-sign checkpoints | R2.5-001 | `MaterialLot`, `LotConsumption` models + `/mes/material-lots*` + `/mes/work-orders/:id/genealogy` + signature on work order completion/cancel |
| [x] | R2.5-005 | Dispatch/scheduling board and line execution UX | R2.5-001 | `/mes/dispatch/board` + `/mes/dispatch/work-orders/:id/schedule` + tablet mode UI (`/mes/tablet`) |
| [x] | R2.5-006 | ERP/external integration hardening + reconciliation | R2.5-001 | `IntegrationSyncJob` model + `/mes/integration-sync*` + reconciliation + retry |

## Boundary
- `R2-004` remains a read-only KPI adapter + dashboard slice.
- `R2.5` is the full MES product scope inside this app.
- Enterprise-forward usability hardening beyond R2.5 is tracked in `docs/backlog/r27_mes_enterprise_nice_to_haves.md`.
