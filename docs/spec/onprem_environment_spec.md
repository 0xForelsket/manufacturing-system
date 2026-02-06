# On-Prem Environment Specification

## Topology
- Environments: `dev`, `validation`, `prod`
- Each environment hosts:
  - API deployment (Express)
  - Worker deployment (BullMQ consumers)
  - PostgreSQL (HA or managed internal equivalent)
  - Redis
  - MinIO
  - Meilisearch
  - Monitoring stack (Prometheus/Grafana/Loki)

## Network and Access
- Internal DNS only; no public ingress
- TLS everywhere (device -> ingress -> service)
- Segmented VLANs for user devices and server workloads
- DB ports restricted to application subnets only

## Identity and Secrets
- SSO/LDAP integration for named users
- Badge/PIN for shared device sessions
- Secrets from internal vault/KMS equivalent
- Key rotation policy documented and automated

## Backup and Recovery
- PostgreSQL PITR enabled
- Nightly MinIO object backup
- Redis persistence as required for queue durability
- Quarterly restore drill in validation environment

## Operational SLOs
- Business-hours uptime >= 99.9%
- Critical incident response < 30 minutes
- Audit log ingestion delay < 60 seconds
