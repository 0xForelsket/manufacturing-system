# On-Prem Environment Specification (Standalone MES)

## Topology
- Environments: `dev`, `validation`, `prod`
- Each environment hosts:
  - API deployment (Express)
  - Web deployment (Vite-built static app)
  - PostgreSQL
  - Redis
  - MinIO
  - Monitoring stack (Prometheus/Grafana/Loki)

## Network and Access
- Internal DNS only
- TLS for device and service traffic
- Segmented VLANs for device and server workloads
- Database ports restricted to app/network allowlists

## Identity and Secrets
- Named user identities
- Shared-device workflow with re-auth for signatures
- Secrets managed in on-prem vault/KMS
- Key rotation documented and enforced

## Backup and Recovery
- PostgreSQL PITR enabled
- MinIO object backups
- Redis persistence configured for rate-limit/session resiliency expectations
- Quarterly restore drill in validation

## Operational SLOs
- Business-hours uptime >= 99.9%
- Critical incident response < 30 minutes
- Audit event availability for review < 60 seconds from write

## Product Scope Guardrail
- This environment supports MES + Training only.
- Removed domains (scan/issues/forms/feed/huddle) are not deployed.
