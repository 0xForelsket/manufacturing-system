# R1 Dependency Checklist

Use this as the primary execution tracker for R1. Keep statuses current as work lands.

## Status Legend
- `[x]` Done
- `[-]` In Progress
- `[ ]` Not Started
- `[!]` Blocked

## Checklist With Dependencies

| Status | ID | Task | Depends On | Evidence / Notes |
|---|---|---|---|---|
| [x] | R1-001 | Initialize repository structure and TypeScript/Bun toolchain | - | `package.json`, `tsconfig.json`, `bun.lock` |
| [x] | R1-002 | Stand up local Docker dependencies (Postgres, Redis, MinIO) | R1-001 | Runtime verified: `redis-cli PING` -> `PONG`; `GET /minio/health/live` -> `200`; containers running |
| [x] | R1-003 | Configure environment management and health checks | R1-001 | `.env.example`, `src/config.ts`, `src/routes/health.ts` |
| [x] | R1-010 | Add user model and role/scope primitives | R1-003 | `prisma/schema.prisma` (`UserScope`, `ScopeType`) |
| [x] | R1-011 | Add shared-device session model (placeholder auth for pilot) | R1-010 | `src/middleware/auth.ts` (Bearer `<userId>:<secret>` placeholder) |
| [x] | R1-012 | Enforce permission checks on regulated endpoints | R1-010, R1-011 | `src/auth/permissions.ts`, route guards |
| [x] | R1-020 | Create instruction and instruction-version schema | R1-001 | `prisma/schema.prisma` |
| [x] | R1-021 | Implement scan context endpoint | R1-020, R1-012 | `src/routes/scan.ts` |
| [x] | R1-022 | Implement instruction detail endpoint with published-version logic | R1-020, R1-012 | `src/routes/work-instructions.ts` |
| [x] | R1-030 | Implement signature capture endpoint with re-auth check | R1-022, R1-012 | `src/routes/work-instructions.ts` |
| [x] | R1-031 | Implement append-only audit event service | R1-001 | `src/services/audit-service.ts` |
| [x] | R1-032 | Implement audit retrieval endpoint with scope filters | R1-031, R1-012 | `src/routes/audit.ts` |
| [x] | R1-040 | Implement issue creation endpoint from scan context | R1-021, R1-012 | `src/routes/issues.ts` |
| [x] | R1-041 | Queue notification job on issue creation | R1-040, R1-002 | `src/services/notification-queue.ts`, `src/workers/issue-notification-worker.ts`; Redis enqueue smoke test passed |
| [x] | R1-050 | Add API integration tests for thin slice | R1-021, R1-022, R1-030, R1-032, R1-040 | `tests/thin-slice.test.ts` (13 tests passing, including lockout/rate-limit + token rotation/logout) |
| [x] | R1-051 | Add validation evidence template references | R1-030, R1-031, R1-032 | `docs/validation/templates/*` + references added in `docs/spec/part11_validation_pack.md` |
| [x] | R1-052 | Produce R1 demo script and go/no-go checklist | R1-050, R1-051 | `docs/backlog/r1_demo_and_gonogo.md` |
| [x] | R1-060 | Replace placeholder bearer auth with signed session tokens and rotation | R1-011, R1-012 | `src/routes/auth.ts`, `src/services/session-service.ts`, `src/auth/tokens.ts`, middleware updated |
| [x] | R1-061 | Harden credential validation (hashing, lockout, rate limiting) | R1-060 | `src/auth/secret.ts`, lockout fields in `users`, rate-limit middleware applied to login/signature routes |
| [x] | R1-062 | Add Redis worker integration test coverage | R1-041 | `tests/redis-worker.integration.test.ts`, `bun run test:redis` passing |
| [x] | R1-063 | Populate validation evidence pack for QA review | R1-051, R1-052 | `docs/validation/evidence/R1_*_2026-02-06.*` artifacts generated |
| [x] | R1-064 | Back rate limiting with Redis for distributed deployments | R1-061, R1-002 | `src/middleware/rate-limit.ts`, `tests/redis-rate-limit.integration.test.ts`, `bun run test:redis` |
| [x] | R1-070 | Build frontend thin slice with shadcn/ui | R1-060, R1-021, R1-022, R1-030, R1-032, R1-040 | `web/src/features/*`, route-level code splitting, `bun run web:build` + `bun run web:lint` passing |
| [x] | R1-071 | Add scan-context tabs and scoped issue list feature | R1-040, R1-070 | `GET /issues` + FE `Instructions/Issues/Forms` tabs, `tests/thin-slice.test.ts` updated |
| [x] | R1-072 | Implement issue assignment and resolve lifecycle | R1-040, R1-070 | `PATCH /issues/:issueId/assign`, `PATCH /issues/:issueId/status`, `src/routes/issues.ts`, issue assignment/status history in Prisma |
| [x] | R1-073 | Enable QR code scan resolution in UI and API | R1-021, R1-070 | `GET /scan/code/:codeValue`, camera scan controls in `web/src/features/scan/scan-page.tsx` |
| [x] | R1-074 | Add offline queue and sync for forms/issues | R1-072, R1-073 | `web/src/lib/offline-queue.ts`, idempotent `operationId` on issue/form submission APIs + storage |
| [x] | R1-075 | Add FE Playwright E2E and validation evidence | R1-074 | `tests/e2e/r1-workflows.spec.ts`, `playwright.config.ts`, `docs/validation/evidence/R1_FE_E2E_execution_2026-02-06.md` |

## Critical Path (Current)
- No open critical-path items in this R1 checklist snapshot.

## Next Up
- Replace temporary QA placeholders with named approvers/signatures.
- Expand offline queue contract to include issue status transitions and feed posting.
