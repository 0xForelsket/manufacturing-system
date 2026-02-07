import { WorkOrderStatus } from "@prisma/client";
import { describe, expect, it } from "vitest";
import {
  buildMaintenanceOverlapMap,
  buildPmLockoutMap,
  buildScheduleConflictMap,
  calculateMinutesBetween,
  deriveScheduledEndAt,
  isLatePlannedWorkOrder
} from "../../../../src/routes/mes/schemas.js";

describe("MES scheduling helpers", () => {
  it("builds schedule conflicts for overlapping work orders on the same machine", () => {
    const orders = [
      {
        id: "wo-1",
        machineId: "M-1",
        scheduledStartAt: new Date("2026-02-07T08:00:00.000Z"),
        scheduledEndAt: new Date("2026-02-07T09:00:00.000Z"),
        plannedDurationMinutes: null
      },
      {
        id: "wo-2",
        machineId: "M-1",
        scheduledStartAt: new Date("2026-02-07T08:30:00.000Z"),
        scheduledEndAt: new Date("2026-02-07T09:15:00.000Z"),
        plannedDurationMinutes: null
      },
      {
        id: "wo-3",
        machineId: "M-2",
        scheduledStartAt: new Date("2026-02-07T08:30:00.000Z"),
        scheduledEndAt: new Date("2026-02-07T09:15:00.000Z"),
        plannedDurationMinutes: null
      }
    ];

    const conflictMap = buildScheduleConflictMap(orders);
    expect(conflictMap.get("wo-1")).toEqual(["wo-2"]);
    expect(conflictMap.get("wo-2")).toEqual(["wo-1"]);
    expect(conflictMap.get("wo-3")).toBeUndefined();
  });

  it("detects maintenance overlaps including line-wide windows", () => {
    const orders = [
      {
        id: "wo-1",
        machineId: "M-1",
        scheduledStartAt: new Date("2026-02-07T08:00:00.000Z"),
        scheduledEndAt: new Date("2026-02-07T09:00:00.000Z"),
        plannedDurationMinutes: null
      },
      {
        id: "wo-2",
        machineId: "M-2",
        scheduledStartAt: new Date("2026-02-07T10:00:00.000Z"),
        scheduledEndAt: new Date("2026-02-07T11:00:00.000Z"),
        plannedDurationMinutes: null
      }
    ];

    const windows = [
      {
        id: "mw-line",
        machineId: null,
        startsAt: new Date("2026-02-07T07:50:00.000Z"),
        endsAt: new Date("2026-02-07T08:10:00.000Z")
      },
      {
        id: "mw-machine",
        machineId: "M-2",
        startsAt: new Date("2026-02-07T10:30:00.000Z"),
        endsAt: new Date("2026-02-07T10:45:00.000Z")
      }
    ];

    const overlaps = buildMaintenanceOverlapMap(orders, windows);
    expect(overlaps.get("wo-1")).toEqual(["mw-line"]);
    expect(overlaps.get("wo-2")).toEqual(["mw-machine"]);
  });

  it("maps PM lockouts by machine and line-wide tasks", () => {
    const orders = [
      { id: "wo-1", machineId: "M-1" },
      { id: "wo-2", machineId: "M-2" }
    ];
    const tasks = [
      { id: "pm-line", machineId: null },
      { id: "pm-m2", machineId: "M-2" }
    ];

    const lockoutMap = buildPmLockoutMap(orders, tasks);
    expect(lockoutMap.get("wo-1")).toEqual(["pm-line"]);
    expect(lockoutMap.get("wo-2")).toEqual(["pm-line", "pm-m2"]);
  });

  it("derives scheduling times and late planned status correctly", () => {
    const scheduledStartAt = new Date("2026-02-07T08:00:00.000Z");
    expect(deriveScheduledEndAt(scheduledStartAt, 90)?.toISOString()).toBe("2026-02-07T09:30:00.000Z");
    expect(calculateMinutesBetween(scheduledStartAt, new Date("2026-02-07T10:15:00.000Z"))).toBe(135);

    expect(
      isLatePlannedWorkOrder({
        status: WorkOrderStatus.planned,
        dueAt: new Date("2000-01-01T00:00:00.000Z"),
        scheduledStartAt: null
      })
    ).toBe(true);

    expect(
      isLatePlannedWorkOrder({
        status: WorkOrderStatus.completed,
        dueAt: new Date("2000-01-01T00:00:00.000Z"),
        scheduledStartAt: null
      })
    ).toBe(false);
  });
});
