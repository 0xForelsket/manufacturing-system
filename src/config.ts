import dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

const defaultQueueDriver = process.env.NODE_ENV === "test" ? "memory" : "redis";
const defaultRateLimitDriver = process.env.NODE_ENV === "test" ? "memory" : "redis";
const defaultRequireEscalationWorker = process.env.NODE_ENV === "production";

const envSchema = z.object({
  PORT: z.coerce.number().default(3000),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().default("redis://localhost:6379"),
  CORS_ORIGIN: z
    .string()
    .default("http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  LOG_PRETTY: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .default("false"),
  QUEUE_DRIVER: z.enum(["redis", "memory"]).default(defaultQueueDriver),
  RATE_LIMIT_DRIVER: z.enum(["redis", "memory"]).default(defaultRateLimitDriver),
  RATE_LIMIT_REDIS_PREFIX: z.string().min(1).default("cwp:ratelimit"),
  HEALTH_REDIS_TIMEOUT_MS: z.coerce.number().int().positive().default(1000),
  WORKER_HEARTBEAT_STALE_SECONDS: z.coerce.number().int().positive().default(180),
  HEALTH_REQUIRE_ESCALATION_WORKER: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .default(defaultRequireEscalationWorker ? "true" : "false"),
  MES_KPI_DRIVER: z.enum(["mock", "http"]).default("mock"),
  MES_KPI_BASE_URL: z.string().default(""),
  MES_KPI_TIMEOUT_MS: z.coerce.number().int().positive().default(1500),
  MES_KPI_RETRY_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(5).default(3),
  MES_KPI_RETRY_BASE_DELAY_MS: z.coerce.number().int().min(0).default(150),
  MES_EXCEPTION_ESCALATION_INTERVAL_SECONDS: z.coerce.number().int().positive().default(60),
  AUTH_JWT_SECRET: z.string().min(32).default("local-dev-only-auth-secret-change-me"),
  ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().int().positive().default(15),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(7),
  AUTH_BCRYPT_ROUNDS: z.coerce.number().int().min(8).max(15).default(12),
  AUTH_LOGIN_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
  AUTH_LOGIN_LOCKOUT_MINUTES: z.coerce.number().int().positive().default(15),
  AUTH_SIGNATURE_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
  AUTH_SIGNATURE_LOCKOUT_MINUTES: z.coerce.number().int().positive().default(15),
  LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
  LOGIN_RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().positive().default(300),
  SIGNATURE_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
  SIGNATURE_RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().positive().default(300)
});

export const env = envSchema.parse(process.env);
