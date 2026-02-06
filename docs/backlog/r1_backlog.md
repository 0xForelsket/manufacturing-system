# R1 Backlog (Execution Order)

## Epic 1: Platform Foundation
- R1-001 Initialize repository structure and TypeScript toolchain
- R1-002 Stand up local Docker dependencies (Postgres, Redis, MinIO)
- R1-003 Configure environment management and health checks

## Epic 2: Identity and Authorization
- R1-010 Add user model and role/scope primitives
- R1-011 Add shared-device session model (placeholder auth for pilot)
- R1-012 Enforce permission checks on regulated endpoints

## Epic 3: Instructions and Scan Context
- R1-020 Create instruction and instruction version schema
- R1-021 Implement scan context endpoint
- R1-022 Implement instruction detail endpoint with published version logic

## Epic 4: Part 11 Signatures and Audit
- R1-030 Implement signature capture endpoint with re-auth check
- R1-031 Implement append-only audit event service
- R1-032 Implement audit retrieval endpoint with filters

## Epic 5: Issues Thin Slice
- R1-040 Implement issue create endpoint from scan context
- R1-041 Queue notification job on issue creation

## Epic 6: Validation and Test
- R1-050 Add API integration tests for thin slice
- R1-051 Add validation evidence template references
- R1-052 Produce R1 demo script and go/no-go checklist

## Definition of Done (per ticket)
- Code merged with tests
- Contract docs updated
- Audit behavior verified where applicable
- Security and input validation covered
