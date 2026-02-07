# FS/DS — MES + Training Pilot (MT-206/MT-207)

## Document Control
- Document ID: FSDS-MES-TRN-2026-02-07
- Version: 1.0
- Author: Engineering
- Reviewer: QA (pending)
- Approval Date: Pending QA approval

## Functional Specification (FS)
| FS ID | Linked URS | Feature Behavior | Inputs | Outputs | Error Conditions |
|---|---|---|---|---|---|
| FS-001 | URS-001 | Auth/session middleware validates bearer token and line scope on MES/Training endpoints. | JWT, user scopes, route permissions | Authorized response or access denial | `401 UNAUTHORIZED`, `403 FORBIDDEN`, out-of-scope errors |
| FS-002 | URS-002 | Work instruction signature endpoint requires credential re-auth before signature creation. | instructionId, method, credential, meaning, deviceId | Signature record with signer metadata and timestamp | `401 REAUTH_FAILED`, `404 INSTRUCTION_NOT_FOUND` |
| FS-003 | URS-003 | Work instruction publish creates new version and retraining assignments by skill linkage. | instructionId, content, assignRetraining, dueInDays | Publish response with version/retraining stats | `403 FORBIDDEN`, `404 INSTRUCTION_NOT_FOUND` |
| FS-004 | URS-004 | Exception create path derives SLA due timestamps from line escalation policy/default policy. | line, severity, title, policy config | Exception payload with SLA/escalation fields | `403 FORBIDDEN`, `404 MACHINE_NOT_FOUND` |
| FS-005 | URS-005 | Escalation worker scans overdue exceptions, increments level, records escalation event and audit event. | active policy, exception due fields, current status | Escalation event history and updated exception state | no-op when resolved/within SLA; policy disabled state |
| FS-006 | URS-006 | Handover APIs support create/list/detail/entry/signoff and carry-forward unresolved exceptions at signoff. | line, shift window, entries, signoff summary | Signed handover record with entries and carry-forward items | `404 HANDOVER_NOT_FOUND`, `409 HANDOVER_LOCKED`, `409 HANDOVER_ENTRY_DUPLICATE` |

## Design Specification (DS)
### Architecture Components
- API: Express routes in `src/routes/mes/*.routes.ts`, `src/routes/work-instructions.ts`, `src/routes/skills.ts`, `src/routes/audit.ts`
- Database: Prisma models for exceptions, escalation policy/events, shift handovers/entries, instruction/skills/auth/audit
- Queue/Worker: periodic worker in `src/workers/mes-exception-escalation-worker.ts`
- Audit subsystem: immutable event write path in `src/services/audit.ts` and query route `/audit-events`

### Data Integrity Controls
- Immutable audit events: append-only event writes for regulated and operational actions.
- Signature metadata completeness: signature captures user identity, document version, method intent metadata, and timestamp.
- Record version locking behavior: instruction publish archives previous version; handover signoff locks mutable updates.

### Security Controls
- Authentication method: JWT access token with refresh token session rotation.
- Permission and scope enforcement: permission guards (`mes:*`, training permissions) and line-scope assertions.
- Session controls on shared devices: refresh token rotation and logout revocation.

## Open Risks
- Risk: Escalation worker requires runtime deployment and monitoring in each pilot environment.
- Mitigation: Include `worker:mes-escalations` in deployment checklist and health monitoring playbook.
