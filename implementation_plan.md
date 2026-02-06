# Implementation Plan v2: Internal Connected Worker Platform

> Inspired by Poka-style connected worker platforms.
> This version is execution-ready with locked architecture, strict on-prem deployment from day 1, and FDA 21 CFR Part 11 compliance required for R1 launch.

---

## 1. Locked Decisions (No Alternatives)

### Product Strategy
- Build custom internal platform focused on frontline adoption, compliance, and measurable operational impact.
- Launch via one-line pilot, then scale by controlled release gates.
- Prioritize workflows that replace paper and reduce issue resolution time.

### Technical Stack
- Backend API: `Node.js 22 + TypeScript + Express`
- Realtime: `Socket.IO` (WebSocket + fallback)
- Validation and contracts: `Zod` + generated OpenAPI spec
- Web frontend: `Next.js (React) + Tailwind`
- Mobile frontend: `React Native` (tablet-first, phone-compatible)
- Database: `PostgreSQL`
- Cache/queue: `Redis + BullMQ`
- Object storage: `MinIO` (S3-compatible, on-prem)
- Search: `Meilisearch` (v1 scope)
- Reporting exports: server-side PDF/CSV generation
- Observability: `Prometheus + Grafana + Loki`
- Error tracking: self-hosted Sentry

### Hosting and Operations
- Deployment model: `Strict on-prem from day 1`
- Runtime: on-prem Kubernetes cluster (or equivalent orchestrator approved by IT)
- No production dependency on public cloud services
- CI/CD runners, registry, secrets, and backups hosted on internal infrastructure

### Compliance Requirement
- `FDA 21 CFR Part 11 is mandatory for R1 go-live`
- Any regulated workflow cannot launch without validated e-signature and audit controls

---

## 2. Scope Definition

### In Scope (R1-R3)
- Digital Work Instructions
- Forms and Checklists
- Issues and Task Management
- Factory Feed communication
- QR/barcode deep linking by asset
- E-signature workflows with Part 11 controls
- Offline-capable mobile and web workflows
- Skills matrix and huddle boards (R2)
- Analytics dashboards (R3)
- Limited AI/search enhancements (R3, non-regulated assistance)

### Out of Scope (Until After R3)
- Full no-code workflow automation engine
- Broad external connector marketplace
- Advanced generative AI authoring for regulated content
- Multi-plant global rollout outside initial plant

---

## 3. MVP Definition (R1)

R1 is a compliance-grade pilot for one production line. MVP is intentionally narrow.

### R1 Feature Set
- Module 1: Knowledge Base and Digital Work Instructions (approved publish workflow)
- Module 2: Forms and Checklists (critical forms only)
- Module 3: Issues and Task Management (capture, assign, resolve)
- Module 4: Factory Feed (announcements and call-for-help)
- Capability 9A: E-signatures for regulated actions
- Capability 9B: QR deep links for machine/workstation context
- Offline mode for viewing instructions and completing designated forms/issues

### Not in R1
- Full skills matrix automation
- Tiered huddle board analytics
- AI assistant features beyond basic search
- External CMMS/ERP write-back automation

---

## 4. Architecture Blueprint (On-Prem)

### Application Architecture
- API gateway: Express service exposing REST endpoints and Socket.IO channels
- Service boundaries inside backend:
  - Identity and Access
  - Content and Work Instructions
  - Forms
  - Issues
  - Feed and Notifications
  - Signatures and Audit
  - Sync Engine
- Background workers: BullMQ consumers for notifications, exports, escalations, and sync reconciliation

### Data and Storage
- PostgreSQL: system-of-record relational data
- MinIO: photos/videos/documents and signed export artifacts
- Redis: job queues, short-lived caches, rate limits, websocket session assist
- Meilisearch: indexed instruction and troubleshooting content

### Network and Security (On-Prem)
- Internal-only DNS and TLS termination
- Segmented network zones: user traffic, app tier, data tier
- Device-to-server TLS required
- No direct DB access from client networks
- Centralized logging to Loki with immutable retention policy

### Environments
- `dev`, `validation`, `prod` all on-prem
- Validation environment mirrors prod controls for compliance testing

---

## 5. Compliance Workstream (FDA 21 CFR Part 11 at R1)

This workstream is a launch blocker for R1.

### Required Controls
- Unique user identity and authenticated sessions
- E-signatures linked to record, meaning, timestamp, and signer identity
- Signature manifestation in record views and exports
- Tamper-evident audit trails for create/update/delete/sign actions
- Computer-generated, time-stamped audit trail retained and reviewable
- Controlled document versioning with approval workflow
- Access control and least privilege for regulated actions
- Accurate and complete copies of records for FDA inspection

### Validation Deliverables (R1)
- URS: User Requirements Specification
- FS/DS: Functional and Design Specifications for regulated features
- RTM: Requirements Traceability Matrix
- IQ/OQ/PQ scripts and evidence
- Part 11 SOP set (account lifecycle, e-signature use, audit review, retention)
- Validation summary report with QA sign-off

### E-Signature Requirements (R1)
- Signature methods allowed: password re-entry or PIN + device session identity
- Required signature meanings: Author, Reviewer, Approver, Completed By, Verified By
- Dual-signature workflow for critical forms where required by QA
- Signature invalidation on post-sign edit with forced re-approval

### Compliance Gate Rule
- If any hard compliance criterion fails, R1 go-live is blocked.

---

## 6. Offline-First Sync Contract (Execution Detail)

Offline behavior is a core engineering contract, not a best-effort feature.

### Client Contract
- Every offline write is queued as an operation with:
  - `operation_id` (UUID)
  - `entity_type` and `entity_id`
  - `base_version`
  - `timestamp_local`
  - payload
- Queue is durable on device (encrypted at rest where device policy supports it)
- Sync retries with exponential backoff after reconnect

### Server Contract
- Idempotency by `operation_id`
- Version check on write; reject or merge based on entity policy
- Conflict response returns canonical server record and conflict metadata
- Reconciliation events written to audit log

### Conflict Policy (R1)
- Forms submissions: append-only, no merge
- Issue comments: append-only, no merge
- Issue status changes: last valid state transition wins with audit chain
- Instruction edits: online-only for editors in R1 (no offline editing of regulated content)

### Sync SLOs
- 99% of queued operations sync within 15 minutes of reconnect
- 0 lost acknowledged operations

---

## 7. Authorization Model (RBAC + Scoped Permissions)

### Base Roles
- Operator
- Supervisor
- Department Manager
- Plant Admin
- System Admin

### Permission Model
- Permission tuple: `action + resource + scope`
- Scope levels: `site`, `department`, `line`, `asset`
- Example: `approve:work_instruction:line_A`

### Shared Device Controls
- Fast user switch with badge/PIN
- Auto-lock timeout enforced
- Explicit signer re-authentication for each signature event
- Clear session ownership banner on kiosk/tablet

---

## 8. Data Model Rules

### Modeling Principles
- Normalize operational data into relational tables first
- Use JSON only for extensible metadata and form field schemas
- Store immutable audit events separately from mutable operational state
- Avoid array columns for core relationships where joins are expected

### Core Tables (R1)
- `users`, `roles`, `permissions`, `role_permissions`, `user_scopes`
- `factories`, `lines`, `workstations`, `machines`
- `work_instructions`, `instruction_steps`, `instruction_versions`, `instruction_approvals`
- `form_templates`, `form_fields`, `form_submissions`, `form_submission_values`
- `issues`, `issue_comments`, `issue_assignments`, `issue_status_history`
- `feed_posts`, `feed_comments`, `notifications`
- `asset_codes`, `scan_logs`
- `esignatures`, `signature_workflows`, `signature_events`
- `audit_events` (append-only)
- `sync_operations`, `sync_conflicts`

### Data Retention
- Audit and signature records retained per QA/legal policy (default multi-year)
- Backup policy with tested restore drills per quarter

---

## 9. Release Roadmap With Hard Gates

## R1: Pilot Release (Weeks 1-12)
Goal: Compliance-grade pilot on 1 line (20-50 users), replacing selected paper workflows.

### Delivery Scope
- Platform foundation and on-prem environments
- Modules 1, 2, 3, 4 (reduced scope)
- Capabilities 9A and 9B
- Offline sync for defined workflows
- Validation package and QA sign-off

### R1 Hard Gate Criteria
| Category | Metric | Target | Gate Type |
|---|---|---|---|
| Compliance | Part 11 validation package approved by QA | 100% complete | Hard |
| Compliance | Signature events with required metadata | 100% | Hard |
| Compliance | Tamper-evident audit coverage for regulated actions | 100% | Hard |
| Reliability | Offline sync success after reconnect | >=99% within 15 min | Hard |
| Reliability | Lost acknowledged operations | 0 | Hard |
| Security | Critical/high vulns open at go-live | 0 critical, 0 high | Hard |
| Adoption | Pilot weekly active users | >=60% of target users | Hard |
| UX/Value | Median form completion time vs paper baseline | >=10% faster | Hard |

### R1 Soft Signals
- Worker satisfaction score >= 3.8/5
- Supervisor report prep time reduced >= 10%

## R2: Rollout Release (Weeks 13-24)
Goal: Expand to 3-5 lines and formalize learning/management workflows.

### Delivery Scope
- Complete Module 2 and Module 3 depth
- Module 5 (Training and Skills Matrix) core
- Module 6 (Huddle Boards) core
- Revision-driven retraining for controlled content
- Controlled read integrations (HR identity sync, MES KPI feed)

### R2 Hard Gate Criteria
| Category | Metric | Target | Gate Type |
|---|---|---|---|
| Adoption | Weekly active users across rolled lines | >=70% | Hard |
| Operations | Issue MTTR vs pre-project baseline | >=20% reduction | Hard |
| Operations | Scheduled checklist compliance | >=90% | Hard |
| Training | Assigned training completed by due date | >=85% | Hard |
| Reliability | P95 API latency on core workflows | <=400 ms | Hard |
| Reliability | Sev-1 incidents per month | <=1 | Hard |

### R2 Soft Signals
- Cross-shift communication participation >= 50%
- New hire ramp time reduced >= 20%

## R3: Scale and Intelligence (Weeks 25-40)
Goal: Full-factory rollout, analytics maturity, and selective AI enhancements.

### Delivery Scope
- Module 7 analytics dashboards and exports
- Limited Module 8 capabilities (smart search, summarization drafts)
- Broader integrations (CMMS/ERP bidirectional where approved)
- Performance hardening and admin self-service

### R3 Hard Gate Criteria
| Category | Metric | Target | Gate Type |
|---|---|---|---|
| Plant Impact | Unplanned downtime vs baseline | >=10% reduction | Hard |
| Knowledge | Machine-level instruction coverage | >=85% | Hard |
| Compliance | Quarterly audit trail review pass rate | 100% pass | Hard |
| Reliability | Platform uptime (business hours) | >=99.9% | Hard |
| Data | Scheduled report delivery success | >=99% | Hard |

### R3 Soft Signals
- Supervisor confidence in data quality >= 4.0/5
- Time to prepare tiered-meeting packet reduced >= 30%

---

## 10. Integration Sequencing

### R1
- Identity: LDAP/SSO + shared-device login policies
- Master data import: line, workstation, machine hierarchy
- No risky write-back integrations in pilot

### R2
- HR/HRIS user and org sync (controlled)
- MES read-only KPI feed for huddle widgets

### R3
- CMMS ticket/work-order exchange
- ERP sync where business value is proven and controls are validated

Integration rule: each connector requires contract tests, retry policy, timeout controls, and observable failure alerts before production activation.

---

## 11. Quality and Test Strategy

### Required Test Layers per Release
- Unit tests: business rules, validation, state transitions
- Integration tests: DB + queue + storage flows
- End-to-end tests: critical user journeys on web and mobile
- Offline chaos tests: disconnect/reconnect, duplicate send, conflict handling
- Security tests: authz boundaries, session handling, dependency scan
- Performance tests: load on forms/issues/signatures endpoints

### Release Readiness Checklist
- All hard gate metrics met
- Rollback runbook tested in validation environment
- Backup restore drill passed for latest production-like snapshot
- Monitoring dashboards and alert thresholds reviewed with ops

---

## 12. Team Plan

### Core Team (Peak)
- Product/Program Manager: 1
- Backend Engineers (Express/Node): 3
- Frontend Engineers (Next.js): 2
- Mobile Engineers (React Native): 2
- QA + Test Automation: 2
- DevOps/SRE (on-prem): 2
- Validation/CSV Lead (Part 11): 1
- UX Designer: 1
- Factory SME champions: 2 part-time

### Staffing Note
Part 11 at R1 and strict on-prem operations increase validation and operations load. Understaffing compliance or SRE is the most likely schedule failure mode.

---

## 13. Budget and Timeline Update

### Timeline
- R1: Weeks 1-12
- R2: Weeks 13-24
- R3: Weeks 25-40
- Total planned program: 40 weeks (~10 months) plus stabilization buffer

### Budget Range (Year 1, USD)
| Category | Estimated Range |
|---|---|
| Team and delivery | $900K-$1.8M |
| On-prem infrastructure and licenses | $120K-$350K |
| Devices and ruggedization | $40K-$120K |
| Validation and compliance effort | $120K-$300K |
| Total Year 1 | $1.18M-$2.57M |

Cost profile is intentionally conservative due to on-prem constraints and R1 compliance requirements.

---

## 14. Risk Register (Top Program Risks)

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Compliance evidence not ready by R1 | Medium | Critical | Start validation artifacts in Week 1; weekly QA checkpoints; freeze regulated scope early |
| Offline sync defects in plant conditions | Medium | High | Run field connectivity tests early; enforce sync SLOs as hard gate |
| Adoption gap on floor | Medium | Critical | Co-design with operators; champion model; workflow simplification; rapid UX iteration |
| On-prem infra bottlenecks | Medium | High | Capacity test in Week 6; reserve hardware headroom; staged rollout |
| Scope creep from stakeholders | High | High | Release gate governance; defer non-R1 items; change-control board |
| Integration delays with legacy systems | Medium | Medium | Pull only required read integrations into R2; mock contracts early |

---

## 15. Immediate 30-Day Execution Plan

- Week 1: Finalize URS/FS/DS outline, architecture ADRs, and R1 backlog freeze
- Week 2: Stand up on-prem dev/validation environments and CI/CD baseline
- Week 3: Deliver auth, RBAC scaffolding, and audit-event framework
- Week 4: Deliver first end-to-end thin slice: QR scan -> instruction view -> signature -> audited record

Success condition for first 30 days: one validated thin slice running in validation environment with traceable audit and signature evidence.

---

## 16. Mapping to Original Module Vision

| Original Area | v2 Status |
|---|---|
| Module 1 Knowledge Base | R1 core |
| Module 2 Forms | R1 core, expanded in R2 |
| Module 3 Issues | R1 core, expanded in R2 |
| Module 4 Factory Feed | R1 core |
| Module 5 Skills Matrix | R2 |
| Module 6 Huddle Boards | R2 |
| Module 7 Analytics | R3 |
| Module 8 AI Assistant | Limited R3 |
| 9A E-signatures | R1 hard-gated |
| 9B QR deep linking | R1 core |
| 9C Issue-to-Knowledge conversion | R2 |
| 9D Automation engine | Post-R3 / selective R3 prep |

This sequencing preserves the original product ambition while making delivery and compliance realistic.
