import { describe, expect, it } from "vitest";
import {
  assertValidShiftWindow,
  canTransitionStatus,
  normalizePreferencePayload,
  validMesExceptionTransitions,
  validWorkOrderTransitions
} from "../../../../src/routes/mes/schemas.js";

describe("MES transition + preference helpers", () => {
  it("allows and blocks valid work order transitions", () => {
    expect(canTransitionStatus("planned", "in_progress", validWorkOrderTransitions)).toBe(true);
    expect(canTransitionStatus("completed", "planned", validWorkOrderTransitions)).toBe(false);
    expect(canTransitionStatus("planned", "planned", validWorkOrderTransitions)).toBe(true);
  });

  it("allows and blocks valid exception transitions", () => {
    expect(canTransitionStatus("open", "acknowledged", validMesExceptionTransitions)).toBe(true);
    expect(canTransitionStatus("resolved", "open", validMesExceptionTransitions)).toBe(false);
  });

  it("validates shift windows", () => {
    const startedAt = new Date("2026-02-07T08:00:00.000Z");
    const endedAt = new Date("2026-02-07T16:00:00.000Z");

    expect(() => assertValidShiftWindow(startedAt, endedAt)).not.toThrow();
    expect(() => assertValidShiftWindow(endedAt, startedAt)).toThrow(/Shift endedAt must be after startedAt/);
  });

  it("normalizes known preference namespaces and rejects unexpected keys", () => {
    const normalizedFilters = normalizePreferencePayload("mes.exception.saved_filters", {
      status: "open",
      includeSnoozed: false
    });
    expect(normalizedFilters).toEqual({
      status: "open",
      includeSnoozed: false
    });

    expect(() =>
      normalizePreferencePayload("mes.dashboard.layout", {
        showMyTasksPanel: true,
        unsupported: true
      })
    ).toThrow();
  });

  it("passes through unknown namespaces unchanged", () => {
    const payload = {
      anything: "goes",
      nested: { enabled: true }
    };

    expect(normalizePreferencePayload("custom.namespace", payload)).toEqual(payload);
  });
});
