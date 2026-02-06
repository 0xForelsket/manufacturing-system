# Standalone MES + Training Dependency Checklist

Use this as the active execution tracker for the hard-forked product scope.

## Status Legend
- `[x]` Done
- `[-]` In Progress
- `[ ]` Not Started
- `[!]` Blocked

## Checklist

| Status | ID | Task | Depends On | Evidence / Notes |
|---|---|---|---|---|
| [x] | HF-001 | Remove non-MES backend routes and worker paths | - | `src/app.ts`, removed `src/routes/{scan,issues,forms,feed,huddle}.ts`, removed notification worker files |
| [x] | HF-002 | Remove non-MES Prisma models and enums | HF-001 | `prisma/schema.prisma` + cleanup migration |
| [x] | HF-003 | Reseed only MES + Training scenarios | HF-002 | `prisma/seed.ts` |
| [x] | HF-004 | Frontend route/nav hard-fork to MES + Training IA | HF-001 | `web/src/App.tsx`, `web/src/components/layout/app-shell.tsx` |
| [x] | HF-005 | Add Training landing/list flow | HF-004 | `web/src/features/training/training-page.tsx`, `GET /work-instructions` |
| [x] | HF-006 | Keep instruction signature + publish/retraining UX | HF-005 | `web/src/features/instructions/instruction-page.tsx` |
| [x] | HF-007 | Delete removed-module tests; replace with MES/Training coverage | HF-004 | `tests/*`, `tests/e2e/training-workflows.spec.ts` |
| [x] | HF-008 | Rewrite docs/spec/OpenAPI to standalone scope | HF-007 | README, `docs/spec/*`, `docs/backlog/*`, `openapi/r1-thin-slice.yaml`, `AGENT.md` |
| [x] | HF-009 | Full validation sweep (`test`, `build`, `web:lint`, `web:build`, `test:e2e`) | HF-008 | final validation logs in terminal run |

## Current Critical Path
- None open for hard-fork scope conversion.
