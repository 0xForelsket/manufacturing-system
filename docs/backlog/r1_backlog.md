# Standalone MES + Training Backlog (Execution Order)

## Epic 1: Foundation and Security
- MEST-001 Keep auth/session token lifecycle hardened
- MEST-002 Keep scoped RBAC and line/site scope enforcement
- MEST-003 Keep immutable audit timeline for regulated actions

## Epic 2: Training Core
- MEST-010 Instruction library list endpoint with line scoping
- MEST-011 Instruction detail + Part 11-style signature capture
- MEST-012 Instruction publish workflow with version archive behavior
- MEST-013 Retraining assignment generation on publish
- MEST-014 Skills matrix + assignment lifecycle

## Epic 3: MES Core
- MEST-020 MES control deck KPIs and dispatch signals
- MEST-021 Tablet execution workspace
- MEST-022 Planner grid scheduling/changeover/maintenance workflows
- MEST-023 Quality, downtime, exception, traceability, and integration sync APIs

## Epic 4: Pilot Readiness
- MEST-030 E2E coverage for MES + Training user journeys
- MEST-031 Validation evidence refresh for current scope
- MEST-032 Pilot go/no-go checklist for standalone MES launch

## Definition of Done
- Scope remains MES + Training only
- Tests pass for backend, frontend, and e2e suites
- API/docs updated for changed contracts
- Audit and RBAC behavior verified for regulated flows
