import { WorkerRuntimeStatus } from "@prisma/client";
import { prisma } from "../lib/prisma.js";

function buildDefaultCreate(workerName: string, at: Date, intervalSeconds: number) {
  return {
    workerName,
    status: WorkerRuntimeStatus.starting,
    intervalSeconds,
    startedAt: at,
    lastHeartbeatAt: at,
    totalCycles: 0,
    totalEscalated: 0
  };
}

export async function markWorkerStarting(
  workerName: string,
  intervalSeconds: number,
  startedAt: Date
): Promise<void> {
  await prisma.workerHeartbeat.upsert({
    where: { workerName },
    create: {
      ...buildDefaultCreate(workerName, startedAt, intervalSeconds),
      status: WorkerRuntimeStatus.starting
    },
    update: {
      status: WorkerRuntimeStatus.starting,
      intervalSeconds,
      startedAt,
      lastHeartbeatAt: startedAt,
      lastErrorAt: null,
      lastErrorMessage: null
    }
  });
}

export async function markWorkerSuccess(
  workerName: string,
  cycleDurationMs: number,
  scanned: number,
  escalated: number,
  at: Date
): Promise<void> {
  await prisma.workerHeartbeat.upsert({
    where: { workerName },
    create: {
      ...buildDefaultCreate(workerName, at, 0),
      status: WorkerRuntimeStatus.healthy,
      lastSuccessAt: at,
      lastCycleDurationMs: cycleDurationMs,
      lastScanned: scanned,
      lastEscalated: escalated,
      totalCycles: 1,
      totalEscalated: escalated
    },
    update: {
      status: WorkerRuntimeStatus.healthy,
      lastHeartbeatAt: at,
      lastSuccessAt: at,
      lastCycleDurationMs: cycleDurationMs,
      lastScanned: scanned,
      lastEscalated: escalated,
      totalCycles: {
        increment: 1
      },
      totalEscalated: {
        increment: escalated
      }
    }
  });
}

export async function markWorkerFailure(
  workerName: string,
  errorMessage: string,
  at: Date
): Promise<void> {
  await prisma.workerHeartbeat.upsert({
    where: { workerName },
    create: {
      ...buildDefaultCreate(workerName, at, 0),
      status: WorkerRuntimeStatus.error,
      lastErrorAt: at,
      lastErrorMessage: errorMessage
    },
    update: {
      status: WorkerRuntimeStatus.error,
      lastHeartbeatAt: at,
      lastErrorAt: at,
      lastErrorMessage: errorMessage
    }
  });
}

export async function markWorkerStopping(workerName: string, at: Date): Promise<void> {
  await prisma.workerHeartbeat.upsert({
    where: { workerName },
    create: {
      ...buildDefaultCreate(workerName, at, 0),
      status: WorkerRuntimeStatus.stopped
    },
    update: {
      status: WorkerRuntimeStatus.stopped,
      lastHeartbeatAt: at
    }
  });
}
