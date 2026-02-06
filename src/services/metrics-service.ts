import type { NextFunction, Request, Response } from "express";
import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from "prom-client";

const registry = new Registry();
collectDefaultMetrics({
  register: registry,
  prefix: "mes_nodejs_"
});

const requestCounter = new Counter({
  name: "mes_http_requests_total",
  help: "Total HTTP requests handled by the MES API.",
  labelNames: ["method", "route", "status_code"] as const,
  registers: [registry]
});

const requestDuration = new Histogram({
  name: "mes_http_request_duration_seconds",
  help: "HTTP request latency in seconds.",
  labelNames: ["method", "route", "status_code"] as const,
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10],
  registers: [registry]
});

const readinessGauge = new Gauge({
  name: "mes_readiness_check",
  help: "Readiness check status (1 pass, 0 fail).",
  labelNames: ["check"] as const,
  registers: [registry]
});

const workerHeartbeatAgeGauge = new Gauge({
  name: "mes_worker_heartbeat_age_seconds",
  help: "Age in seconds since the last heartbeat for a worker.",
  labelNames: ["worker"] as const,
  registers: [registry]
});

const workerCycleDurationGauge = new Gauge({
  name: "mes_worker_last_cycle_duration_ms",
  help: "Duration in milliseconds for the last completed worker cycle.",
  labelNames: ["worker"] as const,
  registers: [registry]
});

const workerTotalCyclesGauge = new Gauge({
  name: "mes_worker_total_cycles",
  help: "Total completed worker cycles.",
  labelNames: ["worker"] as const,
  registers: [registry]
});

const workerTotalEscalatedGauge = new Gauge({
  name: "mes_worker_total_escalated",
  help: "Total escalated exceptions processed by worker.",
  labelNames: ["worker"] as const,
  registers: [registry]
});

for (const check of ["database", "redis", "mesEscalationsWorker"] as const) {
  readinessGauge.set({ check }, 0);
}

function resolveRouteLabel(req: Request): string {
  const routePath =
    typeof req.route?.path === "string"
      ? req.route.path
      : Array.isArray(req.route?.path)
        ? (req.route.path[0] ?? "unmatched")
        : "unmatched";

  if (routePath === "unmatched") {
    return "unmatched";
  }

  const fullPath = `${req.baseUrl ?? ""}${routePath}`.replace(/\/{2,}/g, "/");
  return fullPath.length > 0 ? fullPath : "/";
}

export function httpMetricsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const startedAt = process.hrtime.bigint();

  res.on("finish", () => {
    const route = resolveRouteLabel(req);
    const statusCode = String(res.statusCode);
    const method = req.method.toUpperCase();
    const elapsedSeconds = Number(process.hrtime.bigint() - startedAt) / 1_000_000_000;

    requestCounter.inc({ method, route, status_code: statusCode }, 1);
    requestDuration.observe({ method, route, status_code: statusCode }, elapsedSeconds);
  });

  next();
}

export function setReadinessMetric(check: string, healthy: boolean): void {
  readinessGauge.set({ check }, healthy ? 1 : 0);
}

export function setWorkerMetricState(input: {
  worker: string;
  heartbeatAgeSeconds: number;
  lastCycleDurationMs: number;
  totalCycles: number;
  totalEscalated: number;
}): void {
  workerHeartbeatAgeGauge.set({ worker: input.worker }, input.heartbeatAgeSeconds);
  workerCycleDurationGauge.set({ worker: input.worker }, input.lastCycleDurationMs);
  workerTotalCyclesGauge.set({ worker: input.worker }, input.totalCycles);
  workerTotalEscalatedGauge.set({ worker: input.worker }, input.totalEscalated);
}

export async function metricsPayload(): Promise<string> {
  return registry.metrics();
}

export function metricsContentType(): string {
  return registry.contentType;
}
