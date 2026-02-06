import { z } from "zod";
import { env } from "../config.js";
import { AppError } from "../lib/errors.js";

export type MesKpiDriver = "mock" | "http";
export type MesKpiTrend = "up" | "down" | "flat";
export type MesKpiStatus = "on_track" | "watch" | "off_track";

export interface MesKpiRequest {
  line: string;
  machineId?: string;
  windowMinutes: number;
}

export interface MesKpiItem {
  kpiKey: string;
  label: string;
  value: number;
  unit: string;
  target: number;
  trend: MesKpiTrend;
  status: MesKpiStatus;
  machineId: string | null;
  capturedAt: Date;
}

export interface MesKpiSummary {
  onTrack: number;
  watch: number;
  offTrack: number;
}

export interface MesKpiSnapshot {
  line: string;
  machineId: string | null;
  windowMinutes: number;
  capturedAt: Date;
  source: {
    driver: MesKpiDriver;
    attempts: number;
    timeoutMs: number;
    maxAttempts: number;
  };
  items: MesKpiItem[];
  summary: MesKpiSummary;
}

export type MesKpiFetch = (input: string | URL, init?: RequestInit) => Promise<Response>;

export interface MesKpiAdapterOptions {
  driver?: MesKpiDriver;
  baseUrl?: string;
  timeoutMs?: number;
  maxAttempts?: number;
  retryBaseDelayMs?: number;
  fetchImpl?: MesKpiFetch;
}

const mesKpiItemResponseSchema = z.object({
  kpiKey: z.string().min(1),
  label: z.string().min(1),
  value: z.number().finite(),
  unit: z.string().min(1),
  target: z.number().finite(),
  trend: z.enum(["up", "down", "flat"]),
  status: z.enum(["on_track", "watch", "off_track"]),
  machineId: z.string().nullable().optional(),
  capturedAt: z.coerce.date().optional()
});

const mesKpiSnapshotResponseSchema = z.object({
  line: z.string().min(1),
  machineId: z.string().nullable().optional(),
  windowMinutes: z.number().int().positive().optional(),
  capturedAt: z.coerce.date().optional(),
  items: z.array(mesKpiItemResponseSchema).min(1)
});

interface ResolvedMesKpiOptions {
  driver: MesKpiDriver;
  baseUrl: string;
  timeoutMs: number;
  maxAttempts: number;
  retryBaseDelayMs: number;
  fetchImpl: MesKpiFetch;
}

function resolveOptions(options: MesKpiAdapterOptions | undefined): ResolvedMesKpiOptions {
  return {
    driver: options?.driver ?? env.MES_KPI_DRIVER,
    baseUrl: options?.baseUrl ?? env.MES_KPI_BASE_URL,
    timeoutMs: options?.timeoutMs ?? env.MES_KPI_TIMEOUT_MS,
    maxAttempts: options?.maxAttempts ?? env.MES_KPI_RETRY_MAX_ATTEMPTS,
    retryBaseDelayMs: options?.retryBaseDelayMs ?? env.MES_KPI_RETRY_BASE_DELAY_MS,
    fetchImpl: options?.fetchImpl ?? fetch
  };
}

function stableHash(value: string): number {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return hash;
}

function trendFromSeed(seed: number, offset: number): MesKpiTrend {
  const selector = (seed >> offset) % 3;
  if (selector === 0) {
    return "up";
  }
  if (selector === 1) {
    return "flat";
  }
  return "down";
}

function statusFromTarget(value: number, target: number): MesKpiStatus {
  const ratio = value / target;
  if (ratio >= 0.98) {
    return "on_track";
  }
  if (ratio >= 0.92) {
    return "watch";
  }
  return "off_track";
}

function summarize(items: MesKpiItem[]): MesKpiSummary {
  return items.reduce(
    (acc, item) => {
      if (item.status === "on_track") {
        acc.onTrack += 1;
      } else if (item.status === "watch") {
        acc.watch += 1;
      } else {
        acc.offTrack += 1;
      }
      return acc;
    },
    {
      onTrack: 0,
      watch: 0,
      offTrack: 0
    }
  );
}

function createMockSnapshot(request: MesKpiRequest, options: ResolvedMesKpiOptions): MesKpiSnapshot {
  const now = new Date();
  const machineId = request.machineId ?? null;
  const seed = stableHash(`${request.line}:${machineId ?? "line"}:${request.windowMinutes}`);

  const throughputTarget = 160;
  const throughputValue = 130 + (seed % 35);
  const throughputStatus = statusFromTarget(throughputValue, throughputTarget);

  const oeeTarget = 85;
  const oeeValue = 76 + ((seed >> 5) % 15);
  const oeeStatus = statusFromTarget(oeeValue, oeeTarget);

  const fpyTarget = 98;
  const fpyValue = 93 + ((seed >> 9) % 7);
  const fpyStatus = statusFromTarget(fpyValue, fpyTarget);

  const items: MesKpiItem[] = [
    {
      kpiKey: "throughput_units_per_hour",
      label: "Throughput",
      value: throughputValue,
      unit: "units_per_hour",
      target: throughputTarget,
      trend: trendFromSeed(seed, 2),
      status: throughputStatus,
      machineId,
      capturedAt: now
    },
    {
      kpiKey: "oee_percent",
      label: "OEE",
      value: Number(oeeValue.toFixed(1)),
      unit: "percent",
      target: oeeTarget,
      trend: trendFromSeed(seed, 8),
      status: oeeStatus,
      machineId,
      capturedAt: now
    },
    {
      kpiKey: "first_pass_yield_percent",
      label: "First Pass Yield",
      value: Number(fpyValue.toFixed(1)),
      unit: "percent",
      target: fpyTarget,
      trend: trendFromSeed(seed, 13),
      status: fpyStatus,
      machineId,
      capturedAt: now
    }
  ];

  return {
    line: request.line,
    machineId,
    windowMinutes: request.windowMinutes,
    capturedAt: now,
    source: {
      driver: "mock",
      attempts: 1,
      timeoutMs: options.timeoutMs,
      maxAttempts: options.maxAttempts
    },
    items,
    summary: summarize(items)
  };
}

function toErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

function isAbortError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  return error.name === "AbortError" || error.name === "TimeoutError";
}

function isRetryableMesError(error: unknown): boolean {
  if (!(error instanceof AppError)) {
    return false;
  }
  return error.code === "MES_TIMEOUT" || error.code === "MES_UPSTREAM_ERROR";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function withAttemptDetails(error: AppError, attempts: number, maxAttempts: number): AppError {
  const details = isRecord(error.details) ? error.details : {};
  return new AppError(error.statusCode, error.code, error.message, {
    ...details,
    attempts,
    maxAttempts
  });
}

async function sleep(delayMs: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, delayMs));
}

async function fetchHttpSnapshotOnce(
  request: MesKpiRequest,
  options: ResolvedMesKpiOptions,
  attempt: number
): Promise<MesKpiSnapshot> {
  if (!options.baseUrl.trim()) {
    throw new AppError(500, "MES_CONFIG_ERROR", "MES_KPI_BASE_URL must be set when MES_KPI_DRIVER=http");
  }

  let url: URL;
  try {
    url = new URL("/kpis", options.baseUrl);
  } catch {
    throw new AppError(500, "MES_CONFIG_ERROR", "MES_KPI_BASE_URL is not a valid URL", {
      baseUrl: options.baseUrl
    });
  }

  url.searchParams.set("line", request.line);
  url.searchParams.set("windowMinutes", String(request.windowMinutes));
  if (request.machineId) {
    url.searchParams.set("machineId", request.machineId);
  }

  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(), options.timeoutMs);

  let response: Response;
  try {
    response = await options.fetchImpl(url, {
      method: "GET",
      headers: {
        accept: "application/json"
      },
      signal: controller.signal
    });
  } catch (error) {
    if (controller.signal.aborted || isAbortError(error)) {
      throw new AppError(504, "MES_TIMEOUT", `MES KPI request timed out after ${options.timeoutMs}ms`, {
        attempt,
        timeoutMs: options.timeoutMs
      });
    }

    throw new AppError(502, "MES_UPSTREAM_ERROR", "MES KPI upstream request failed", {
      attempt,
      reason: toErrorMessage(error)
    });
  } finally {
    clearTimeout(timeoutHandle);
  }

  if (!response.ok) {
    const bodySnippet = await response
      .text()
      .then((value) => value.slice(0, 200))
      .catch(() => "");

    if (response.status >= 500 || response.status === 429) {
      throw new AppError(502, "MES_UPSTREAM_ERROR", `MES KPI upstream returned ${response.status}`, {
        attempt,
        upstreamStatus: response.status,
        bodySnippet
      });
    }

    throw new AppError(502, "MES_UPSTREAM_REJECTED", `MES KPI upstream rejected request with status ${response.status}`, {
      attempt,
      upstreamStatus: response.status,
      bodySnippet
    });
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new AppError(502, "MES_INVALID_RESPONSE", "MES KPI upstream did not return valid JSON", {
      attempt
    });
  }

  const parsed = mesKpiSnapshotResponseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new AppError(502, "MES_INVALID_RESPONSE", "MES KPI upstream response schema mismatch", {
      attempt,
      issues: parsed.error.flatten()
    });
  }

  if (parsed.data.line !== request.line) {
    throw new AppError(502, "MES_INVALID_RESPONSE", "MES KPI upstream line mismatch", {
      attempt,
      expectedLine: request.line,
      receivedLine: parsed.data.line
    });
  }

  const capturedAt = parsed.data.capturedAt ?? new Date();
  const machineId = parsed.data.machineId ?? request.machineId ?? null;
  const items: MesKpiItem[] = parsed.data.items.map((item) => ({
    kpiKey: item.kpiKey,
    label: item.label,
    value: item.value,
    unit: item.unit,
    target: item.target,
    trend: item.trend,
    status: item.status,
    machineId: item.machineId ?? machineId,
    capturedAt: item.capturedAt ?? capturedAt
  }));

  return {
    line: request.line,
    machineId,
    windowMinutes: parsed.data.windowMinutes ?? request.windowMinutes,
    capturedAt,
    source: {
      driver: "http",
      attempts: attempt,
      timeoutMs: options.timeoutMs,
      maxAttempts: options.maxAttempts
    },
    items,
    summary: summarize(items)
  };
}

export async function fetchMesKpiSnapshot(
  request: MesKpiRequest,
  options?: MesKpiAdapterOptions
): Promise<MesKpiSnapshot> {
  const resolved = resolveOptions(options);

  if (resolved.driver === "mock") {
    return createMockSnapshot(request, resolved);
  }

  let attemptsUsed = 0;
  let lastError: unknown;

  for (let attempt = 1; attempt <= resolved.maxAttempts; attempt += 1) {
    attemptsUsed = attempt;
    try {
      return await fetchHttpSnapshotOnce(request, resolved, attempt);
    } catch (error) {
      lastError = error;
      if (attempt >= resolved.maxAttempts || !isRetryableMesError(error)) {
        break;
      }

      const backoffMs = resolved.retryBaseDelayMs * 2 ** (attempt - 1);
      if (backoffMs > 0) {
        await sleep(backoffMs);
      }
    }
  }

  if (lastError instanceof AppError) {
    throw withAttemptDetails(lastError, attemptsUsed, resolved.maxAttempts);
  }

  throw new AppError(502, "MES_UPSTREAM_ERROR", "MES KPI request failed", {
    attempts: attemptsUsed,
    maxAttempts: resolved.maxAttempts,
    reason: toErrorMessage(lastError)
  });
}
