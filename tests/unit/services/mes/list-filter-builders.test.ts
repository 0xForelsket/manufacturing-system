import { describe, expect, it } from "vitest";
import {
  buildMesExceptionListWhere,
  buildMesExceptionOrderBy,
  buildMesExceptionTake
} from "../../../../src/services/mes/exception-service.js";
import { buildWorkOrderListWhere } from "../../../../src/services/mes/work-order-service.js";

describe("MES list filter builders", () => {
  it("builds work order where filters with optional machine and status", () => {
    expect(buildWorkOrderListWhere({ line: "Line A" })).toEqual({
      line: "Line A"
    });

    expect(
      buildWorkOrderListWhere({
        line: "Line A",
        machineId: "M-100",
        status: "planned"
      })
    ).toEqual({
      line: "Line A",
      machineId: "M-100",
      status: "planned"
    });
  });

  it("builds exception where filters with scope, snooze, search, and cursor guards", () => {
    const now = new Date("2026-02-06T00:00:00.000Z");
    const where = buildMesExceptionListWhere(
      {
        line: "Line A",
        status: "open",
        machineId: "M-100",
        ownerUserId: "u1",
        includeSnoozed: false,
        search: " motor ",
        cursor: {
          createdAt: "2026-02-05T12:00:00.000Z",
          exceptionId: "ex-1"
        }
      },
      now
    );

    expect(where).toEqual({
      AND: [
        { line: "Line A" },
        { status: "open" },
        { machineId: "M-100" },
        { ownerUserId: "u1" },
        {
          OR: [{ snoozedUntil: null }, { snoozedUntil: { lte: now } }]
        },
        {
          OR: [
            { title: { contains: "motor", mode: "insensitive" } },
            { description: { contains: "motor", mode: "insensitive" } },
            { type: { contains: "motor", mode: "insensitive" } }
          ]
        },
        {
          OR: [
            { createdAt: { lt: new Date("2026-02-05T12:00:00.000Z") } },
            { createdAt: new Date("2026-02-05T12:00:00.000Z"), id: { lt: "ex-1" } }
          ]
        }
      ]
    });
  });

  it("returns deterministic orderBy and take contracts", () => {
    expect(buildMesExceptionOrderBy("updatedAt")).toEqual([{ updatedAt: "desc" }, { id: "desc" }]);
    expect(buildMesExceptionOrderBy("ackDueAt")).toEqual([{ ackDueAt: "asc" }, { createdAt: "desc" }, { id: "desc" }]);
    expect(buildMesExceptionOrderBy("resolveDueAt")).toEqual([{ resolveDueAt: "asc" }, { createdAt: "desc" }, { id: "desc" }]);
    expect(buildMesExceptionOrderBy("createdAt")).toEqual([{ createdAt: "desc" }, { id: "desc" }]);
    expect(buildMesExceptionOrderBy("severity")).toEqual([{ createdAt: "desc" }, { id: "desc" }]);

    expect(buildMesExceptionTake("createdAt", 25)).toBe(26);
    expect(buildMesExceptionTake("severity", 25)).toBe(25);
  });
});
