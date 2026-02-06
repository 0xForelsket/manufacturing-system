import request from "supertest";
import { WorkerRuntimeStatus } from "@prisma/client";
import { afterEach, describe, expect, it } from "vitest";
import { app } from "../src/app.js";
import {
  clearHealthServiceOverridesForTests,
  setHealthServiceOverridesForTests
} from "../src/services/health-service.js";

describe("ops readiness endpoint", () => {
  afterEach(() => {
    clearHealthServiceOverridesForTests();
  });

  it("returns ready when all required checks are healthy", async () => {
    setHealthServiceOverridesForTests({
      workerRequired: true,
      databaseCheck: async () => ({ healthy: true, latencyMs: 2 }),
      redisCheck: async () => ({ healthy: true, latencyMs: 3 }),
      workerCheck: async () => ({
        healthy: true,
        latencyMs: 1,
        status: WorkerRuntimeStatus.healthy,
        stale: false,
        ageSeconds: 4,
        totalCycles: 10,
        totalEscalated: 3,
        lastCycleDurationMs: 50
      })
    });

    const response = await request(app).get("/api/v1/health/ready").expect(200);

    expect(response.body.status).toBe("ready");
    expect(response.body.checks.database.healthy).toBe(true);
    expect(response.body.checks.redis.healthy).toBe(true);
    expect(response.body.checks.mesEscalationsWorker.healthy).toBe(true);
  });

  it("returns not_ready when a required dependency fails", async () => {
    setHealthServiceOverridesForTests({
      workerRequired: true,
      databaseCheck: async () => ({ healthy: false, latencyMs: 5, error: "database offline" }),
      redisCheck: async () => ({ healthy: true, latencyMs: 2 }),
      workerCheck: async () => ({
        healthy: true,
        latencyMs: 1,
        status: WorkerRuntimeStatus.healthy,
        stale: false,
        ageSeconds: 1,
        totalCycles: 5,
        totalEscalated: 0,
        lastCycleDurationMs: 40
      })
    });

    const response = await request(app).get("/api/v1/health/ready").expect(503);

    expect(response.body.status).toBe("not_ready");
    expect(response.body.checks.database.error).toBe("database offline");
  });

  it("treats stale worker as degraded when worker check is optional and as not_ready when required", async () => {
    setHealthServiceOverridesForTests({
      workerRequired: false,
      databaseCheck: async () => ({ healthy: true, latencyMs: 1 }),
      redisCheck: async () => ({ healthy: true, latencyMs: 1 }),
      workerCheck: async () => ({
        healthy: false,
        latencyMs: 1,
        status: WorkerRuntimeStatus.error,
        stale: true,
        ageSeconds: 600,
        error: "Heartbeat is stale (600s old)",
        totalCycles: 20,
        totalEscalated: 7,
        lastCycleDurationMs: 70
      })
    });

    const degraded = await request(app).get("/api/v1/health/ready").expect(200);
    expect(degraded.body.status).toBe("degraded");

    setHealthServiceOverridesForTests({
      workerRequired: true,
      databaseCheck: async () => ({ healthy: true, latencyMs: 1 }),
      redisCheck: async () => ({ healthy: true, latencyMs: 1 }),
      workerCheck: async () => ({
        healthy: false,
        latencyMs: 1,
        status: WorkerRuntimeStatus.error,
        stale: true,
        ageSeconds: 600,
        error: "Heartbeat is stale (600s old)",
        totalCycles: 20,
        totalEscalated: 7,
        lastCycleDurationMs: 70
      })
    });

    const notReady = await request(app).get("/api/v1/health/ready").expect(503);
    expect(notReady.body.status).toBe("not_ready");
  });
});
