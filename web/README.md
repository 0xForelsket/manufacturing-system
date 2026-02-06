# MES + Training Frontend (`web/`)

React application for the standalone MES product.

## Scope
- MES control deck (`/mes`)
- MES planner (`/mes/planner`)
- MES tablet execution (`/mes/tablet`)
- Training hub (`/training`)
  - Skills matrix + assignments (`/training/skills`)
  - Instruction detail/signature/publish (`/training/instructions/:instructionId`)
- Audit timeline (`/audit`)

## Stack
- Bun
- React + TypeScript + Vite
- React Router
- TanStack Query
- shadcn/ui + Tailwind

## Run

```bash
bun install
bun run dev
```

The dev server proxies `/api/*` to `http://localhost:3000` by default.

## Build and Lint

```bash
bun run lint
bun run build
```

## Notes
- Post-login default route is `/mes`.
- Navigation is intentionally limited to MES + Training + Audit.
