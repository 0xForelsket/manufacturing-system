# R1 Frontend (web)

Tablet-first React frontend for the R1 thin slice.

## Stack
- Bun
- React + TypeScript + Vite
- shadcn/ui + Tailwind v4
- React Router
- TanStack Query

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

## Covered workflows
- Login (with lockout/rate-limit error handling)
- Scan context lookup
- Camera QR scan with manual fallback
- Instruction detail and e-signature capture
- Issue creation + supervisor assignment/resolve controls
- Checklist execution and submission from scan context
- Offline queue and sync for issue/form submissions
- Factory feed compose + stream
- Supervisor audit filtering and CSV export
