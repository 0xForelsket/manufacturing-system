# Monitoring and Alert Thresholds (Pilot)

## SLI/SLO Mapping
- Availability SLI: `/api/v1/health/ready` success rate.
- Worker freshness SLI: heartbeat age for `mes-escalations`.
- Escalation processing SLI: worker cycle progression and escalation throughput.

Target SLOs (pilot):
- Readiness success >= 99.5% during pilot operating window.
- Worker heartbeat age <= `WORKER_HEARTBEAT_STALE_SECONDS` for >= 99% of checks.
- Critical incident acknowledgment <= 30 minutes.

## Alert Rules

### Alert A: Readiness Failure
- Signal: `/api/v1/health/ready` returns `503`.
- Trigger: 3 consecutive failures over 3 minutes.
- Severity: High.
- Action: execute runbook triage and restore required dependency health.

### Alert B: Escalation Worker Stale
- Signal: `mes_worker_heartbeat_age_seconds{worker="mes-escalations"}`.
- Trigger: value > `WORKER_HEARTBEAT_STALE_SECONDS` for 2 consecutive intervals.
- Severity: High.
- Action: restart worker and verify heartbeat recovers.

### Alert C: Escalation Worker Error State
- Signal: readiness check `mesEscalationsWorker.healthy=false` with status `error`.
- Trigger: first detection.
- Severity: High.
- Action: inspect worker logs, restart process, capture incident details.

### Alert D: Escalation Throughput Drop
- Signal: `mes_worker_total_cycles` unchanged for > 2 worker intervals while API is healthy.
- Severity: Medium.
- Action: validate worker process and DB connectivity.

## Dashboard Panels (recommended)
1. Readiness status over time (`ready/degraded/not_ready`).
2. Worker heartbeat age gauge.
3. Worker cycle duration trend.
4. Worker total cycles and total escalated counters.
5. HTTP request rate and latency percentiles for `/api/v1/mes/*`.

## Pilot Governance Integration
- Include alert outcomes in UAT execution notes.
- Any High-severity unresolved alert blocks go/no-go sign-off.
