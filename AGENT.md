# AGENT Workflow Guide (MES-First)

This repository is a standalone MES + Training product. Agent changes should preserve that boundary.

## Product Boundaries

### Allowed Domains
- Auth/session/RBAC/audit foundations
- MES APIs and UI (`/mes`, `/mes/planner`, `/mes/tablet`)
- Training APIs and UI (work instructions/signatures/publish + skills/assignments/matrix)

### Disallowed Domains
Do not reintroduce these modules:
- Scan context
- Issues
- Forms/checklists
- Feed/huddle
- Queue workers dedicated to removed domains

## Preferred Workflow
1. Run baseline checks before substantial changes.
2. Make scope-constrained changes with hard-deletes over feature flags.
3. Update tests and docs in the same change.
4. Run full validation before finalizing.

## Common Commands

```bash
bun run test
bun run build
bun run web:lint
bun run web:build
bun run test:e2e
```

## Routing Rules
- Backend route registration in `src/app.ts` should include only:
  - `health`, `auth`, `work-instructions`, `skills`, `mes`, `audit`
- Frontend app routes in `web/src/App.tsx` should include only:
  - `/login`, `/mes`, `/mes/planner`, `/mes/tablet`, `/training`, `/training/skills`, `/training/instructions/:instructionId`, `/audit`
- Default post-login route: `/mes`

## Data Model Rules
- Keep Prisma models only for MES + Training + auth/session/audit + shared machine/scope data.
- If a model exists only for removed domains, delete it and migrate forward.

## Testing Expectations
- Keep coverage for:
  - auth/session/rbac/audit
  - MES control deck/planner/tablet
  - training instruction sign/publish/retraining
  - skills assignment/matrix progression
- Removed-domain tests should be deleted, not skipped.
