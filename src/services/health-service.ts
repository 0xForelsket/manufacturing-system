import { WorkerRuntimeStatus } from "@prisma/client";
import { env } from "../config.js";
import { prisma } from "../lib/prisma.js";
import { pingRedisWithTimeout } from "../lib/redis.js";
import { setReadinessMetric, setWorkerMetricState } from "./metrics-service.js";

export const ESCALATION_WORKER_NAME = "mes-escalations";

export interface DependencyCheckResult {
  healthy: boolean;
  latencyMs: number;
  error?: string;
}

export interface WorkerCheckResult extends DependencyCheckResult {
  status?: WorkerRuntimeStatus;
  stale?: boolean;
  ageSeconds?: number;
  totalCycles?: number;
  totalEscalated?: number;
  lastCycleDurationMs?: number;
}

export interface ReadinessCheckStatus extends DependencyCheckResult {
  required: boolean;
}

export interface WorkerReadinessCheckStatus extends ReadinessCheckStatus {
  status?: WorkerRuntimeStatus;
  stale?: boolean;
  ageSeconds?: number;
}

export interface ReadinessReport {
  status: "ready" | "degraded" | "not_ready";
  time: string;
  checks: {
    database: ReadinessCheckStatus;
    redis: ReadinessCheckStatus;
    mesEscalationsWorker: WorkerReadinessCheckStatus;
  };
}

interface HealthServiceOverrides {
  databaseCheck?: () => Promise<DependencyCheckResult>;
  redisCheck?: () => Promise<DependencyCheckResult>;
  workerCheck?: () => Promise<WorkerCheckResult>;
  workerRequired?: boolean;
}

let overrides: HealthServiceOverrides = {};

async function runDatabaseCheck(): Promise<DependencyCheckResult> {
  const startedAt = Date.now();

  try {
    await prisma.$queryRaw`SELECT 1`;
    return {
      healthy: true,
      latencyMs: Date.now() - startedAt
    };
  } catch (error) {
    return {
      healthy: false,
      latencyMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message : "Database readiness check failed"
    };
  }
}

async function runRedisCheck(): Promise<DependencyCheckResult> {
  return pingRedisWithTimeout(env.HEALTH_REDIS_TIMEOUT_MS);
}

async function runWorkerCheck(): Promise<WorkerCheckResult> {
  const startedAt = Date.now();

  try {
    const worker = await prisma.workerHeartbeat.findUnique({
      where: {
        workerName: ESCALATION_WORKER_NAME
      },
      select: {
        status: true,
        lastHeartbeatAt: true,
        lastCycleDurationMs: true,
        totalCycles: true,
        totalEscalated: true
      }
    });

    if (!worker) {
      return {
        healthy: false,
        latencyMs: Date.now() - startedAt,
        error: "No worker heartbeat record found"
      };
    }

    const ageSeconds = Math.floor((Date.now() - worker.lastHeartbeatAt.getTime()) / 1000);
    const stale = ageSeconds > env.WORKER_HEARTBEAT_STALE_SECONDS;
    const healthyStatus = worker.status === WorkerRuntimeStatus.healthy || worker.status === WorkerRuntimeStatus.starting;

    return {
      healthy: healthyStatus && !stale,
      latencyMs: Date.now() - startedAt,
      status: worker.status,
      stale,
      ageSeconds,
      totalCycles: worker.totalCycles,
      totalEscalated: worker.totalEscalated,
      lastCycleDurationMs: worker.lastCycleDurationMs ?? 0,
      error: stale
        ? `Heartbeat is stale (${ageSeconds}s old)`
        : healthyStatus
          ? undefined
          : `Worker status is ${worker.status}`
    };
  } catch (error) {
    return {
      healthy: false,
      latencyMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message : "Worker readiness check failed"
    };
  }
}

export async function getReadinessReport(): Promise<ReadinessReport> {
  const [database, redis, worker] = await Promise.all([
    overrides.databaseCheck ? overrides.databaseCheck() : runDatabaseCheck(),
    overrides.redisCheck ? overrides.redisCheck() : runRedisCheck(),
    overrides.workerCheck ? overrides.workerCheck() : runWorkerCheck()
  ]);

  const workerRequired = overrides.workerRequired ?? env.HEALTH_REQUIRE_ESCALATION_WORKER;

  const checks = {
    database: {
      ...database,
      required: true
    },
    redis: {
      ...redis,
      required: true
    },
    mesEscalationsWorker: {
      ...worker,
      required: workerRequired
    }
  };

  setReadinessMetric("database", checks.database.healthy);
  setReadinessMetric("redis", checks.redis.healthy);
  setReadinessMetric("mesEscalationsWorker", checks.mesEscalationsWorker.healthy);
  setWorkerMetricState({
    worker: ESCALATION_WORKER_NAME,
    heartbeatAgeSeconds: checks.mesEscalationsWorker.ageSeconds ?? -1,
    lastCycleDurationMs: worker.lastCycleDurationMs ?? 0,
    totalCycles: worker.totalCycles ?? 0,
    totalEscalated: worker.totalEscalated ?? 0
  });

  const requiredFailures = [checks.database, checks.redis, checks.mesEscalationsWorker].filter(
    (check) => check.required && !check.healthy
  );
  const optionalFailures = [checks.database, checks.redis, checks.mesEscalationsWorker].filter(
    (check) => !check.required && !check.healthy
  );

  const status =
    requiredFailures.length > 0
      ? "not_ready"
      : optionalFailures.length > 0
        ? "degraded"
        : "ready";

  return {
    status,
    time: new Date().toISOString(),
    checks
  };
}

export function setHealthServiceOverridesForTests(nextOverrides: HealthServiceOverrides): void {
  overrides = nextOverrides;
}

export function clearHealthServiceOverridesForTests(): void {
  overrides = {};
}
