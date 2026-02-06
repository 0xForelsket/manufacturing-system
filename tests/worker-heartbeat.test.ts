import { WorkerRuntimeStatus } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma.js";
import { seedDatabase } from "../prisma/seed.js";
import {
  markWorkerFailure,
  markWorkerStarting,
  markWorkerStopping,
  markWorkerSuccess
} from "../src/services/worker-heartbeat-service.js";

const workerName = "mes-escalations";

describe("worker heartbeat service", () => {
  beforeEach(async () => {
    await seedDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("tracks start, success, and stop lifecycle transitions", async () => {
    const startedAt = new Date(Date.now() - 10_000);
    await markWorkerStarting(workerName, 60, startedAt);

    const started = await prisma.workerHeartbeat.findUniqueOrThrow({
      where: { workerName }
    });
    expect(started.status).toBe(WorkerRuntimeStatus.starting);
    expect(started.intervalSeconds).toBe(60);

    const successAt = new Date();
    await markWorkerSuccess(workerName, 120, 9, 2, successAt);

    const healthy = await prisma.workerHeartbeat.findUniqueOrThrow({
      where: { workerName }
    });
    expect(healthy.status).toBe(WorkerRuntimeStatus.healthy);
    expect(healthy.lastScanned).toBe(9);
    expect(healthy.lastEscalated).toBe(2);
    expect(healthy.totalCycles).toBeGreaterThanOrEqual(1);
    expect(healthy.totalEscalated).toBeGreaterThanOrEqual(2);

    await markWorkerStopping(workerName, new Date());
    const stopped = await prisma.workerHeartbeat.findUniqueOrThrow({
      where: { workerName }
    });
    expect(stopped.status).toBe(WorkerRuntimeStatus.stopped);
  });

  it("stores failure details when worker cycle fails", async () => {
    const failureAt = new Date();
    await markWorkerFailure(workerName, "cycle timeout", failureAt);

    const row = await prisma.workerHeartbeat.findUniqueOrThrow({
      where: { workerName }
    });
    expect(row.status).toBe(WorkerRuntimeStatus.error);
    expect(row.lastErrorMessage).toContain("cycle timeout");
    expect(row.lastErrorAt).not.toBeNull();
    expect(row.lastHeartbeatAt.getTime()).toBeGreaterThanOrEqual(failureAt.getTime());
  });
});
