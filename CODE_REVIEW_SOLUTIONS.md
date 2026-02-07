# Code Review Solutions: Connected Worker Platform (MES)

> Comprehensive remediation plan for the issues identified during code review.
> Organized by priority: **P0** (do first), **P1** (next sprint), **P2** (backlog).

---

## Quick Status Checklist (Current)

- [x] P0 - Break Up the God File (`mes.ts`)
- [x] P0 - Extract a Service Layer
- [x] P0 - Eliminate Prisma Include Duplication
- [x] P1 - Add Cursor-Based Pagination (target endpoints)
- [ ] P1 - Fix Bulk Operation Atomicity (intentionally deferred; partial-success kept)
- [x] P1 - Constrain `z.unknown()` Payloads
- [x] P1 - Add Security Hardening Middleware
- [x] P1 - Unit Test Coverage for Business Logic (focused coverage expanded in `tests/unit/services/mes`)
- [x] P2 - Deduplicate Shared Utility Functions
- [x] P2 - Fix `AppError` Class Name
- [x] P2 - Generate OpenAPI from Zod Schemas
- [ ] P2 - Squash Migration History
- [x] P2 - Scope `express.json()` Limits Per Route

---

## Table of Contents

1. [P0 - Break Up the God File (`mes.ts`)](#p0---break-up-the-god-file-mests)
2. [P0 - Extract a Service Layer](#p0---extract-a-service-layer)
3. [P0 - Eliminate Prisma Include Duplication](#p0---eliminate-prisma-include-duplication)
4. [P1 - Add Cursor-Based Pagination](#p1---add-cursor-based-pagination)
5. [P1 - Fix Bulk Operation Atomicity](#p1---fix-bulk-operation-atomicity)
6. [P1 - Constrain `z.unknown()` Payloads](#p1---constrain-zunknown-payloads)
7. [P1 - Add Security Hardening Middleware](#p1---add-security-hardening-middleware)
8. [P1 - Unit Test Coverage for Business Logic](#p1---unit-test-coverage-for-business-logic)
9. [P2 - Deduplicate Shared Utility Functions](#p2---deduplicate-shared-utility-functions)
10. [P2 - Fix `AppError` Class Name](#p2---fix-apperror-class-name)
11. [P2 - Generate OpenAPI from Zod Schemas](#p2---generate-openapi-from-zod-schemas)
12. [P2 - Squash Migration History](#p2---squash-migration-history)
13. [P2 - Scope `express.json()` Limits Per Route](#p2---scope-expressjson-limits-per-route)

---

## P0 - Break Up the God File (`mes.ts`)

### Problem

`src/routes/mes.ts` is 7,534 lines. It contains every MES domain — work orders,
exceptions, quality, materials, scheduling, handovers, changeovers, maintenance,
PM tasks, preferences, integration sync, and KPIs — in a single file. This makes
the file unreviewable, un-mergeable by concurrent developers, and impossible to
reason about in isolation.

### Solution

Split into domain-specific route modules under `src/routes/mes/`, re-exporting
a combined router from an index file.

#### Target directory structure

```
src/routes/mes/
  index.ts                    # combines sub-routers, exports mesRouter
  schemas/
    shared.ts                 # queryBooleanSchema, pagination helpers
    work-order.schemas.ts
    exception.schemas.ts
    quality.schemas.ts
    material.schemas.ts
    downtime.schemas.ts
    dispatch.schemas.ts
    handover.schemas.ts
    changeover.schemas.ts
    maintenance.schemas.ts
    pm-task.schemas.ts
    integration.schemas.ts
    preference.schemas.ts
    kpi.schemas.ts
  work-orders.routes.ts       # ~400 lines: CRUD, status changes, production events
  exceptions.routes.ts        # ~800 lines: CRUD, ack, resolve, snooze, bulk, escalation policies
  quality.routes.ts           # ~200 lines: quality checks, nonconformances
  materials.routes.ts         # ~200 lines: material lots, lot consumption
  downtime.routes.ts          # ~150 lines: downtime events
  dispatch.routes.ts          # ~400 lines: dispatch board, bulk scheduling, planner templates
  handovers.routes.ts         # ~500 lines: shift handovers, handover templates, entries
  changeovers.routes.ts       # ~300 lines: changeover standards, changeover runs
  maintenance.routes.ts       # ~250 lines: maintenance windows, PM tasks
  integration.routes.ts       # ~250 lines: integration sync, reconciliation, retry
  preferences.routes.ts       # ~100 lines: user preferences
  kpi.routes.ts               # ~50 lines:  KPI snapshot endpoint
  my-work.routes.ts           # ~150 lines: aggregated my-work dashboard
  helpers.ts                  # shared route-level helpers (state machine, mapping fns)
```

#### `src/routes/mes/index.ts`

```ts
import { Router } from "express";
import { workOrderRoutes } from "./work-orders.routes.js";
import { exceptionRoutes } from "./exceptions.routes.js";
import { qualityRoutes } from "./quality.routes.js";
import { materialRoutes } from "./materials.routes.js";
import { downtimeRoutes } from "./downtime.routes.js";
import { dispatchRoutes } from "./dispatch.routes.js";
import { handoverRoutes } from "./handovers.routes.js";
import { changeoverRoutes } from "./changeovers.routes.js";
import { maintenanceRoutes } from "./maintenance.routes.js";
import { integrationRoutes } from "./integration.routes.js";
import { preferenceRoutes } from "./preferences.routes.js";
import { kpiRoutes } from "./kpi.routes.js";
import { myWorkRoutes } from "./my-work.routes.js";

export const mesRouter = Router();

mesRouter.use(workOrderRoutes);
mesRouter.use(exceptionRoutes);
mesRouter.use(qualityRoutes);
mesRouter.use(materialRoutes);
mesRouter.use(downtimeRoutes);
mesRouter.use(dispatchRoutes);
mesRouter.use(handoverRoutes);
mesRouter.use(changeoverRoutes);
mesRouter.use(maintenanceRoutes);
mesRouter.use(integrationRoutes);
mesRouter.use(preferenceRoutes);
mesRouter.use(kpiRoutes);
mesRouter.use(myWorkRoutes);
```

#### Migration approach

1. Create the new directory structure and `index.ts`.
2. Move one domain at a time (start with the smallest — `kpi.routes.ts`).
3. After each move, run the full test suite to verify no regressions.
4. `app.ts` continues to import from `./routes/mes.js` which now points to the
   index re-export — zero changes needed in app wiring.
5. Delete the old `mes.ts` once all domains are migrated.

#### `src/routes/mes/helpers.ts` (shared state machine + mappers)

Move these out of the monolith into this file:

```ts
// State transition maps
export const validWorkOrderTransitions = { ... };
export const validOperationTransitions = { ... };
export const validNonconformanceTransitions = { ... };
export const validMesExceptionTransitions = { ... };
export const validChangeoverRunTransitions = { ... };
export const validMaintenanceWindowTransitions = { ... };
export const validPmTaskTransitions = { ... };

export function canTransitionStatus<T extends string>(
  from: T, to: T, transitions: Record<T, T[]>
): boolean { ... }

// Response mapping functions
export function mapWorkOrder(workOrder: ...) { ... }
export function mapMesException(exception: ...) { ... }
export function mapShiftHandover(handover: ...) { ... }
export function mapUserPreference(preference: ...) { ... }
// ... etc
```

---

## P0 - Extract a Service Layer

### Problem

Every route handler in `mes.ts` contains inline business logic: database queries,
state validation, transaction management, and response mapping all live inside
`async (req, res, next) => { ... }`. This makes business rules untestable without
HTTP, forces duplication, and tightly couples the transport layer to the domain.

### Solution

Create service modules per domain that encapsulate business logic. Route handlers
become thin wrappers that parse input, call a service, and format the response.

#### Target directory structure

```
src/services/
  work-order-service.ts
  exception-service.ts
  quality-service.ts
  material-service.ts
  downtime-service.ts
  dispatch-service.ts
  handover-service.ts
  changeover-service.ts
  maintenance-service.ts
  integration-service.ts
  preference-service.ts
```

#### Example: `src/services/work-order-service.ts`

```ts
import { Prisma, WorkOrderStatus } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { AppError } from "../lib/errors.js";
import { createAuditEvent } from "./audit-service.js";
import { verifySecret } from "../auth/secret.js";
import { canTransitionStatus, validWorkOrderTransitions } from "../routes/mes/helpers.js";
import { WORK_ORDER_INCLUDE } from "./includes.js";

export interface CreateWorkOrderInput {
  line: string;
  machineId?: string;
  orderCode: string;
  partNumber: string;
  description?: string;
  targetQuantity: number;
  priority: number;
  plannedDurationMinutes?: number;
  scheduledStartAt?: Date;
  dueAt?: Date;
  schedulerNote?: string;
  operations: Array<{
    sequence: number;
    code: string;
    name: string;
    assignedUserId?: string;
  }>;
}

export interface ChangeWorkOrderStatusInput {
  workOrderId: string;
  status: WorkOrderStatus;
  reason?: string;
  credential?: string;
  actorUserId: string;
}

export async function createWorkOrder(
  input: CreateWorkOrderInput,
  actorUserId: string
) {
  if (input.machineId) {
    await assertMachineMatchesLine(input.machineId, input.line);
  }

  return prisma.$transaction(async (tx) => {
    const workOrder = await tx.workOrder.create({
      data: {
        line: input.line,
        machineId: input.machineId,
        orderCode: input.orderCode,
        partNumber: input.partNumber,
        description: input.description,
        targetQuantity: input.targetQuantity,
        priority: input.priority,
        plannedDurationMinutes: input.plannedDurationMinutes,
        scheduledStartAt: input.scheduledStartAt,
        dueAt: input.dueAt,
        schedulerNote: input.schedulerNote,
        createdByUserId: actorUserId,
        operations: {
          create: input.operations.map((op) => ({
            sequence: op.sequence,
            code: op.code,
            name: op.name,
            assignedUserId: op.assignedUserId,
          })),
        },
      },
      include: WORK_ORDER_INCLUDE,
    });

    await createAuditEvent(tx, {
      actorUserId,
      action: "mes.work_order_created",
      entityType: "work_order",
      entityId: workOrder.id,
      metadata: { line: workOrder.line, orderCode: workOrder.orderCode },
    });

    return workOrder;
  });
}

export async function changeWorkOrderStatus(input: ChangeWorkOrderStatusInput) {
  const [workOrder, currentUser] = await Promise.all([
    prisma.workOrder.findUnique({
      where: { id: input.workOrderId },
      include: WORK_ORDER_INCLUDE,
    }),
    prisma.user.findUnique({
      where: { id: input.actorUserId },
      select: { authSecret: true },
    }),
  ]);

  if (!workOrder) {
    throw new AppError(404, "WORK_ORDER_NOT_FOUND", `Work order ${input.workOrderId} not found`);
  }

  if (!currentUser) {
    throw new AppError(401, "UNAUTHORIZED", "Authentication required");
  }

  if (!canTransitionStatus(workOrder.status, input.status, validWorkOrderTransitions)) {
    throw new AppError(
      409,
      "INVALID_WORK_ORDER_STATUS_TRANSITION",
      `Cannot transition ${workOrder.status} -> ${input.status}`
    );
  }

  // Re-auth for terminal states
  const isTerminal =
    input.status === WorkOrderStatus.completed ||
    input.status === WorkOrderStatus.cancelled;

  if (isTerminal && workOrder.status !== input.status) {
    if (!input.credential) {
      throw new AppError(422, "MES_SIGNATURE_REQUIRED", "Credential required");
    }
    const valid = await verifySecret(input.credential, currentUser.authSecret);
    if (!valid) {
      throw new AppError(401, "REAUTH_FAILED", "Signature re-authentication failed");
    }
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.workOrder.update({
      where: { id: input.workOrderId },
      data: {
        status: input.status,
        // ... conditional fields based on status
      },
      include: WORK_ORDER_INCLUDE,
    });

    await createAuditEvent(tx, {
      actorUserId: input.actorUserId,
      action: "mes.work_order_status_changed",
      entityType: "work_order",
      entityId: updated.id,
      metadata: {
        fromStatus: workOrder.status,
        toStatus: updated.status,
      },
    });

    return updated;
  });
}
```

#### Resulting route handler (thin wrapper)

```ts
// src/routes/mes/work-orders.routes.ts
import { Router } from "express";
import { requirePermission } from "../../middleware/rbac.js";
import { requireAuthContext, assertLineScope } from "../../auth/permissions.js";
import { changeWorkOrderStatus } from "../../services/work-order-service.js";
import { workOrderParamsSchema, workOrderStatusBodySchema } from "./schemas/work-order.schemas.js";
import { mapWorkOrder } from "./helpers.js";

export const workOrderRoutes = Router();

workOrderRoutes.patch(
  "/mes/work-orders/:workOrderId/status",
  requirePermission("mes:execute"),
  async (req, res, next) => {
    try {
      const auth = requireAuthContext(req);
      const { workOrderId } = workOrderParamsSchema.parse(req.params);
      const body = workOrderStatusBodySchema.parse(req.body);

      assertLineScope(req, /* line must be fetched or passed */);

      const updated = await changeWorkOrderStatus({
        workOrderId,
        status: body.status,
        reason: body.reason,
        credential: body.credential,
        actorUserId: auth.user.id,
      });

      res.status(200).json(mapWorkOrder(updated));
    } catch (error) {
      next(error);
    }
  }
);
```

#### Benefits

- **Testable**: Service functions can be unit-tested by mocking `prisma` — no HTTP required.
- **Reusable**: The `my-work` endpoint can call service functions from multiple domains.
- **Readable**: Route handlers drop from ~100 lines to ~15 lines each.

---

## P0 - Eliminate Prisma Include Duplication

### Problem

The same `include` / `select` blocks are copy-pasted 40+ times across `mes.ts`.
For example, the "user summary" select appears everywhere:

```ts
{ select: { id: true, displayName: true, email: true } }
```

And the full exception include block is repeated for every exception endpoint.

### Solution

Create a shared includes module.

#### `src/services/includes.ts`

```ts
import { Prisma } from "@prisma/client";

// Reusable select for user references in includes
export const USER_SUMMARY_SELECT = {
  select: {
    id: true,
    displayName: true,
    email: true,
  },
} satisfies Prisma.UserDefaultArgs;

export const WORK_ORDER_INCLUDE = {
  machine: {
    select: { id: true, name: true, line: true },
  },
  createdBy: USER_SUMMARY_SELECT,
  startedBy: USER_SUMMARY_SELECT,
  completedBy: USER_SUMMARY_SELECT,
  operations: {
    orderBy: { sequence: "asc" as const },
    include: {
      assignedUser: USER_SUMMARY_SELECT,
    },
  },
} satisfies Prisma.WorkOrderInclude;

export const MES_EXCEPTION_INCLUDE = {
  raisedBy: USER_SUMMARY_SELECT,
  owner: USER_SUMMARY_SELECT,
  acknowledgedBy: USER_SUMMARY_SELECT,
  resolvedBy: USER_SUMMARY_SELECT,
} satisfies Prisma.MesExceptionInclude;

export const SHIFT_HANDOVER_INCLUDE = {
  createdBy: USER_SUMMARY_SELECT,
  signedOffBy: USER_SUMMARY_SELECT,
  _count: {
    select: { entries: true },
  },
} satisfies Prisma.ShiftHandoverInclude;

// Add more as needed for quality checks, changeovers, etc.
```

#### Usage in service/route code

```ts
import { WORK_ORDER_INCLUDE, MES_EXCEPTION_INCLUDE } from "../services/includes.js";

const workOrder = await prisma.workOrder.findUnique({
  where: { id: workOrderId },
  include: WORK_ORDER_INCLUDE,
});

const exception = await prisma.mesException.findUnique({
  where: { id: exceptionId },
  include: MES_EXCEPTION_INCLUDE,
});
```

Using `satisfies` ensures full type safety with Prisma's generated types while
keeping the constants reusable. Adding a field to `USER_SUMMARY_SELECT` now
automatically propagates to every query that uses it.

---

## P1 - Add Cursor-Based Pagination

### Problem

Every list endpoint uses `take: query.limit` with no pagination mechanism. Users
can only see the first N records and have no way to page through older data.

### Solution

Add cursor-based pagination using Prisma's native cursor support. Cursor-based
is preferred over offset-based because it's stable under concurrent inserts and
performs well with large datasets.

#### Shared pagination schema

```ts
// src/routes/mes/schemas/shared.ts
import { z } from "zod";

export const paginationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  cursor: z.string().min(1).optional(),
});

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

export interface PaginatedResponse<T> {
  items: T[];
  pagination: {
    count: number;
    hasMore: boolean;
    nextCursor: string | null;
  };
}

export function paginatedResult<T extends { id: string }>(
  items: T[],
  limit: number
): PaginatedResponse<T> {
  // Fetch limit + 1 to detect hasMore, then slice
  const hasMore = items.length > limit;
  const page = hasMore ? items.slice(0, limit) : items;
  const nextCursor = hasMore ? page[page.length - 1].id : null;

  return {
    items: page,
    pagination: {
      count: page.length,
      hasMore,
      nextCursor,
    },
  };
}
```

#### Updated query pattern

```ts
// In a service or route:
const items = await prisma.workOrder.findMany({
  where: { line: query.line, status: query.status },
  orderBy: { createdAt: "desc" },
  take: query.limit + 1,   // fetch one extra to detect hasMore
  ...(query.cursor
    ? { cursor: { id: query.cursor }, skip: 1 }
    : {}),
  include: WORK_ORDER_INCLUDE,
});

res.status(200).json(paginatedResult(items.map(mapWorkOrder), query.limit));
```

#### Response shape

```json
{
  "items": [ ... ],
  "pagination": {
    "count": 50,
    "hasMore": true,
    "nextCursor": "cm9xx..."
  }
}
```

Clients pass `?cursor=cm9xx...` to fetch the next page.

---

## P1 - Fix Bulk Operation Atomicity

### Problem

Bulk acknowledge and bulk resolve (`mes.ts:3632-3781`, `3783-3900+`) iterate
over exception IDs and open a **separate `$transaction`** per item. If the server
crashes mid-loop, some items are updated and others are not. There is no way to
resume or detect partial completion.

### Solution

Wrap the entire bulk operation in a single transaction. Use individual try/catch
per item *within* the transaction to collect per-item success/failure results
without aborting the whole batch on a single validation error.

```ts
// src/services/exception-service.ts

export async function bulkAcknowledgeExceptions(
  input: BulkAcknowledgeInput,
  actorUserId: string
) {
  const uniqueIds = [...new Set(input.exceptionIds)];

  return prisma.$transaction(async (tx) => {
    const existingItems = await tx.mesException.findMany({
      where: { id: { in: uniqueIds } },
      select: { id: true, line: true, status: true, acknowledgementNote: true },
    });
    const existingById = new Map(existingItems.map((e) => [e.id, e]));

    const results: BulkResult[] = [];

    for (const exceptionId of uniqueIds) {
      const existing = existingById.get(exceptionId);

      // Validation failures are collected, not thrown
      if (!existing) {
        results.push({ exceptionId, success: false, error: "NOT_FOUND" });
        continue;
      }
      if (existing.line !== input.line) {
        results.push({ exceptionId, success: false, error: "LINE_MISMATCH" });
        continue;
      }
      if (!canTransitionStatus(existing.status, "acknowledged", validMesExceptionTransitions)) {
        results.push({ exceptionId, success: false, error: "INVALID_TRANSITION" });
        continue;
      }

      // Update within the same transaction
      const updated = await tx.mesException.update({
        where: { id: exceptionId },
        data: {
          status: "acknowledged",
          acknowledgedAt: new Date(),
          acknowledgedByUserId: actorUserId,
          acknowledgementNote: input.acknowledgementNote?.trim() || existing.acknowledgementNote,
        },
        include: MES_EXCEPTION_INCLUDE,
      });

      await createAuditEvent(tx, {
        actorUserId,
        action: "mes.exception_acknowledged",
        entityType: "mes_exception",
        entityId: updated.id,
        metadata: { bulk: true },
      });

      results.push({ exceptionId, success: true, exception: updated });
    }

    return results;
  });
}
```

This ensures: either all successful updates commit together, or none of them do.
Items that fail validation are still reported in the results array but don't
block the rest.

---

## P1 - Constrain `z.unknown()` Payloads

### Problem

Several schemas accept `z.unknown()` for fields like `metadata`, `payload`, and
`scheduleDefaults`. This allows arbitrarily large or deeply nested JSON to be
stored, potentially causing performance issues or storage abuse.

### Solution

Replace `z.unknown()` with a constrained JSON schema that limits depth and size.

```ts
// src/routes/mes/schemas/shared.ts

/**
 * JSON value that is capped at:
 * - 50KB serialized size (prevents storage abuse)
 * - Rejects functions, undefined, symbols
 */
export const jsonPayloadSchema = z.unknown().refine(
  (value) => {
    try {
      const serialized = JSON.stringify(value);
      return serialized !== undefined && serialized.length <= 50_000;
    } catch {
      return false;
    }
  },
  { message: "Payload must be JSON-serializable and under 50KB" }
);
```

#### Usage

```ts
const integrationCreateBodySchema = z.object({
  // ...
  payload: jsonPayloadSchema.optional(),
});

const mesPreferenceUpsertBodySchema = z.object({
  // ...
  payload: jsonPayloadSchema,
});

const plannerTemplateCreateBodySchema = z.object({
  // ...
  scheduleDefaults: z.record(z.string(), jsonPayloadSchema),
});
```

For the `productionEventBodySchema.metadata` field, also add:

```ts
metadata: jsonPayloadSchema.optional(),
```

---

## P1 - Add Security Hardening Middleware

### Problem

The application has no CORS configuration and no security headers (Content-Security-Policy,
X-Content-Type-Options, etc.).

### Solution

Add `helmet` for security headers and explicit CORS configuration.

```bash
npm install helmet cors
npm install -D @types/cors
```

#### `src/app.ts` (updated)

```ts
import express from "express";
import helmet from "helmet";
import cors from "cors";
// ... existing imports

export const app = express();

// Security headers
app.use(helmet());

// CORS - configure for your frontend origin
app.use(
  cors({
    origin: process.env.CORS_ORIGIN ?? "http://localhost:5173",
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);

// Disable x-powered-by (defense in depth, also done by helmet)
app.disable("x-powered-by");

app.use(requestLoggingMiddleware);
app.use(httpMetricsMiddleware);
app.use(express.json({ limit: "2mb" }));

// ... rest unchanged
```

Add `CORS_ORIGIN` to the env schema in `config.ts`:

```ts
CORS_ORIGIN: z.string().default("http://localhost:5173"),
```

---

## P1 - Unit Test Coverage for Business Logic

### Problem

The 12 existing test files are integration/contract tests. There are no unit tests
for state transition logic, service functions, KPI HTTP adapter, or auth/scope logic.

### Solution

Once the service layer exists (see P0), add unit tests per domain. Use Vitest's
mocking to isolate from Prisma.

#### Target test structure

```
tests/
  unit/
    services/
      work-order-service.test.ts
      exception-service.test.ts
      changeover-service.test.ts
      dispatch-service.test.ts
      handover-service.test.ts
    helpers/
      state-machine.test.ts          # canTransitionStatus, all transition maps
      schedule-conflict.test.ts      # buildScheduleConflictMap, intervalsOverlap
      maintenance-overlap.test.ts    # buildMaintenanceOverlapMap
    auth/
      permissions.test.ts            # hasPermission, assertLineScope, assertAssetScope
      session-service.test.ts        # token rotation, revocation edge cases
    adapters/
      mes-kpi-adapter-http.test.ts   # HTTP path with mocked fetch
  integration/                       # existing tests moved here
    thin-slice.test.ts
    post-r1-mes-kpi.test.ts
    ...
```

#### Example: `tests/unit/helpers/state-machine.test.ts`

```ts
import { describe, expect, it } from "vitest";
import {
  canTransitionStatus,
  validWorkOrderTransitions,
  validMesExceptionTransitions,
} from "../../../src/routes/mes/helpers.js";

describe("canTransitionStatus", () => {
  it("allows planned -> in_progress for work orders", () => {
    expect(canTransitionStatus("planned", "in_progress", validWorkOrderTransitions)).toBe(true);
  });

  it("blocks completed -> planned for work orders", () => {
    expect(canTransitionStatus("completed", "planned", validWorkOrderTransitions)).toBe(false);
  });

  it("allows same-status transition (no-op)", () => {
    expect(canTransitionStatus("planned", "planned", validWorkOrderTransitions)).toBe(true);
  });

  it("allows open -> acknowledged for exceptions", () => {
    expect(canTransitionStatus("open", "acknowledged", validMesExceptionTransitions)).toBe(true);
  });

  it("blocks resolved -> open for exceptions", () => {
    expect(canTransitionStatus("resolved", "open", validMesExceptionTransitions)).toBe(false);
  });
});
```

#### Example: `tests/unit/auth/permissions.test.ts`

```ts
import { describe, expect, it } from "vitest";
import { hasPermission } from "../../../src/auth/permissions.js";
import type { AuthContext } from "../../../src/auth/types.js";

function makeAuth(role: string): AuthContext {
  return {
    sessionId: "test-session",
    user: {
      id: "user-1",
      email: "test@example.com",
      displayName: "Test",
      role,
      permissions: [],
    },
    scopes: [],
  };
}

describe("hasPermission", () => {
  it("grants mes:read to operator", () => {
    expect(hasPermission(makeAuth("operator"), "mes:read")).toBe(true);
  });

  it("denies audit:read to operator", () => {
    expect(hasPermission(makeAuth("operator"), "audit:read")).toBe(false);
  });

  it("grants all MES permissions to system_admin", () => {
    const admin = makeAuth("system_admin");
    expect(hasPermission(admin, "mes:read")).toBe(true);
    expect(hasPermission(admin, "mes:plan")).toBe(true);
    expect(hasPermission(admin, "mes:execute")).toBe(true);
    expect(hasPermission(admin, "mes:manage")).toBe(true);
  });

  it("returns false for unknown role", () => {
    expect(hasPermission(makeAuth("visitor"), "mes:read")).toBe(false);
  });
});
```

#### Mocking Prisma for service tests

```ts
// tests/unit/services/work-order-service.test.ts
import { describe, expect, it, vi, beforeEach } from "vitest";
import { prisma } from "../../../src/lib/prisma.js";

vi.mock("../../../src/lib/prisma.js", () => ({
  prisma: {
    workOrder: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      findMany: vi.fn(),
    },
    user: {
      findUnique: vi.fn(),
    },
    $transaction: vi.fn((fn) => fn(prisma)),
    // ... add more models as needed
  },
}));

// Then in tests:
vi.mocked(prisma.workOrder.findUnique).mockResolvedValue(mockWorkOrder);
```

---

## P2 - Deduplicate Shared Utility Functions

### Problem

`addMinutes` is defined identically in both `src/routes/auth.ts:35` and
`src/routes/work-instructions.ts:72`. Other small utilities like date math
functions are scattered across files.

### Solution

Create `src/lib/date-utils.ts`:

```ts
export function addMinutes(base: Date, minutes: number): Date {
  return new Date(base.getTime() + minutes * 60 * 1000);
}

export function addDays(base: Date, days: number): Date {
  return new Date(base.getTime() + days * 24 * 60 * 60 * 1000);
}

export function addHours(base: Date, hours: number): Date {
  return new Date(base.getTime() + hours * 60 * 60 * 1000);
}

export function minutesBetween(start: Date, end: Date): number {
  return Math.max(0, Math.round((end.getTime() - start.getTime()) / 60_000));
}
```

Then replace all inline definitions with imports from this module.

---

## P2 - Fix `AppError` Class Name

### Problem

`AppError` extends `Error` but never sets `this.name`. This means `error.name`
defaults to `"Error"` in stack traces, making it harder to distinguish from
generic errors in logs and monitoring tools.

### Solution

```ts
// src/lib/errors.ts
export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}
```

Also make `statusCode`, `code`, and `details` readonly to prevent accidental mutation.

---

## P2 - Generate OpenAPI from Zod Schemas

### Problem

`openapi/r1-thin-slice.yaml` is maintained manually alongside the Zod schemas in
the route files. These will inevitably drift as the API evolves.

### Solution

Use `zod-to-openapi` to generate the OpenAPI spec directly from the Zod schemas.

```bash
npm install @asteasolutions/zod-to-openapi
```

#### Setup

```ts
// src/openapi/registry.ts
import { OpenAPIRegistry, OpenApiGeneratorV31 } from "@asteasolutions/zod-to-openapi";
import { extendZodWithOpenApi } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";

extendZodWithOpenApi(z);

export const registry = new OpenAPIRegistry();

// Register schemas (done in each schema file)
// registry.register("WorkOrderCreate", workOrderCreateBodySchema);

export function generateOpenApiDocument() {
  const generator = new OpenApiGeneratorV31(registry.definitions);
  return generator.generateDocument({
    openapi: "3.1.0",
    info: {
      title: "Connected Worker Platform API",
      version: "0.1.0",
    },
    servers: [{ url: "/api/v1" }],
  });
}
```

Add a script to `package.json`:

```json
"openapi:generate": "tsx scripts/generate-openapi.ts > openapi/generated.yaml"
```

This ensures the spec always matches the runtime validation.

---

## P2 - Squash Migration History

### Problem

18 migrations all dated February 6-7, 2026, many of which are incremental schema
additions from rapid development. This makes the migration history noisy and
slows down fresh database setup.

### Solution

Before the first production deployment, squash into a single baseline migration:

```bash
# 1. Backup the current schema
cp prisma/schema.prisma prisma/schema.prisma.bak

# 2. Delete all migration folders
rm -rf prisma/migrations/

# 3. Create a fresh baseline
npx prisma migrate dev --name baseline

# 4. Verify the new migration matches the current DB schema
npx prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma
```

After squashing, the `prisma/migrations/` directory will contain a single
`YYYYMMDD_baseline/migration.sql` that creates the entire schema from scratch.

**Only do this before the first production deployment.** After that, migrations
must be kept intact for rollback safety.

---

## P2 - Scope `express.json()` Limits Per Route

### Problem

`express.json({ limit: "2mb" })` is applied globally. Most endpoints accept small
JSON bodies (~1-10KB), but the global 2MB limit applies to all of them.

### Solution

Use route-level body size limits for endpoints that need large payloads, and
reduce the global default:

```ts
// src/app.ts
app.use(express.json({ limit: "100kb" }));  // sensible global default
```

For specific routes that need larger payloads (integration sync, work instruction
publishing):

```ts
// src/routes/mes/integration.routes.ts
import express from "express";

integrationRoutes.post(
  "/mes/integration-sync",
  express.json({ limit: "2mb" }),  // override for this route only
  requirePermission("mes:manage"),
  async (req, res, next) => { ... }
);
```

---

## Implementation Order

```
Week 1:  P0 - Create src/services/includes.ts (eliminate duplication)
         P0 - Create src/routes/mes/ directory, migrate kpi + preferences (smallest)
         P2 - Fix AppError.name, deduplicate addMinutes

Week 2:  P0 - Migrate work-orders, exceptions, quality routes to sub-files
         P0 - Extract work-order-service.ts, exception-service.ts

Week 3:  P0 - Migrate remaining routes (dispatch, handovers, changeovers, etc.)
         P0 - Extract remaining services
         P0 - Delete old mes.ts

Week 4:  P1 - Add cursor-based pagination
         P1 - Fix bulk operation atomicity
         P1 - Constrain z.unknown() payloads
         P1 - Add helmet + CORS

Week 5:  P1 - Write unit tests for services, helpers, auth
         P2 - OpenAPI generation from Zod
         P2 - Squash migrations (if pre-production)
         P2 - Scope express.json limits
```

Each step should be its own PR, with the full test suite passing before merge.
