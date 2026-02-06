import { NextFunction, Request, Response } from "express";
import { Redis } from "ioredis";
import { env } from "../config.js";
import { AppError } from "../lib/errors.js";
import { getRedisConnectionOptions } from "../lib/redis-connection.js";

interface RateLimitEntry {
  count: number;
  resetAtMs: number;
}

export interface RateLimitOptions {
  name: string;
  max: number;
  windowMs: number;
  keyGenerator?: (req: Request) => string;
}

interface RateLimitDecision {
  allowed: boolean;
  retryAfterSeconds?: number;
}

interface RateLimitStore {
  consume(options: {
    name: string;
    key: string;
    max: number;
    windowMs: number;
  }): Promise<RateLimitDecision>;
  resetAll(): Promise<void>;
  close(): Promise<void>;
}

const stores = new Map<string, Map<string, RateLimitEntry>>();
let redisClient: Redis | null = null;
let rateLimitStore: RateLimitStore | null = null;

const redisConsumeScript = `
local key = KEYS[1]
local max = tonumber(ARGV[1])
local windowMs = tonumber(ARGV[2])
local current = redis.call("GET", key)

if not current then
  redis.call("SET", key, 1, "PX", windowMs)
  return {1, windowMs}
end

current = tonumber(current)

if current >= max then
  local ttl = redis.call("PTTL", key)
  if ttl < 1 then
    redis.call("PEXPIRE", key, windowMs)
    ttl = windowMs
  end
  return {0, ttl}
end

redis.call("INCR", key)

local ttl = redis.call("PTTL", key)
if ttl < 1 then
  redis.call("PEXPIRE", key, windowMs)
  ttl = windowMs
end

return {1, ttl}
`;

function getStore(name: string): Map<string, RateLimitEntry> {
  const existing = stores.get(name);
  if (existing) {
    return existing;
  }

  const created = new Map<string, RateLimitEntry>();
  stores.set(name, created);
  return created;
}

function cleanupExpiredEntries(store: Map<string, RateLimitEntry>, nowMs: number): void {
  for (const [key, entry] of store.entries()) {
    if (entry.resetAtMs <= nowMs) {
      store.delete(key);
    }
  }
}

function createMemoryStore(): RateLimitStore {
  return {
    async consume(options): Promise<RateLimitDecision> {
      const nowMs = Date.now();
      const store = getStore(options.name);

      cleanupExpiredEntries(store, nowMs);

      const current = store.get(options.key);

      if (!current || current.resetAtMs <= nowMs) {
        store.set(options.key, {
          count: 1,
          resetAtMs: nowMs + options.windowMs
        });
        return { allowed: true };
      }

      if (current.count >= options.max) {
        const retryAfterSeconds = Math.max(1, Math.ceil((current.resetAtMs - nowMs) / 1000));
        return {
          allowed: false,
          retryAfterSeconds
        };
      }

      current.count += 1;
      store.set(options.key, current);
      return { allowed: true };
    },
    async resetAll(): Promise<void> {
      stores.clear();
    },
    async close(): Promise<void> {
      stores.clear();
    }
  };
}

function getRedisClient(): Redis {
  if (!redisClient) {
    redisClient = new Redis(getRedisConnectionOptions());
  }
  return redisClient;
}

function createRedisStore(prefix: string): RateLimitStore {
  return {
    async consume(options): Promise<RateLimitDecision> {
      const redisKey = `${prefix}:${options.name}:${options.key}`;
      const response = (await getRedisClient().eval(
        redisConsumeScript,
        1,
        redisKey,
        String(options.max),
        String(options.windowMs)
      )) as [number | string, number | string];

      const allowed = Number(response[0]) === 1;
      const ttlMs = Math.max(1, Number(response[1]) || options.windowMs);

      if (allowed) {
        return { allowed: true };
      }

      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil(ttlMs / 1000))
      };
    },
    async resetAll(): Promise<void> {
      const client = getRedisClient();
      const pattern = `${prefix}:*`;
      let cursor = "0";

      do {
        const [nextCursor, keys] = (await client.scan(cursor, "MATCH", pattern, "COUNT", "200")) as [string, string[]];
        cursor = nextCursor;

        if (keys.length > 0) {
          await client.del(...keys);
        }
      } while (cursor !== "0");
    },
    async close(): Promise<void> {
      if (redisClient) {
        await redisClient.quit();
        redisClient = null;
      }
    }
  };
}

function getRateLimitStore(): RateLimitStore {
  if (rateLimitStore) {
    return rateLimitStore;
  }

  rateLimitStore = env.RATE_LIMIT_DRIVER === "redis"
    ? createRedisStore(env.RATE_LIMIT_REDIS_PREFIX)
    : createMemoryStore();

  return rateLimitStore;
}

export function createRateLimiter(options: RateLimitOptions) {
  const keyGenerator =
    options.keyGenerator ??
    ((req: Request) => {
      const ip = req.ip ?? req.socket.remoteAddress ?? "unknown";
      return `${ip}`;
    });

  return (req: Request, res: Response, next: NextFunction): void => {
    const key = keyGenerator(req);
    void getRateLimitStore()
      .consume({
        name: options.name,
        key,
        max: options.max,
        windowMs: options.windowMs
      })
      .then((decision) => {
        if (decision.allowed) {
          next();
          return;
        }

        const retryAfterSeconds = decision.retryAfterSeconds ?? 1;
        res.setHeader("Retry-After", String(retryAfterSeconds));
        next(
          new AppError(429, "RATE_LIMITED", `${options.name} rate limit exceeded`, {
            retryAfterSeconds
          })
        );
      })
      .catch((error) => {
        next(
          new AppError(503, "RATE_LIMITER_UNAVAILABLE", `${options.name} rate limiter unavailable`, {
            driver: env.RATE_LIMIT_DRIVER,
            cause: error instanceof Error ? error.message : "unknown"
          })
        );
      });
  };
}

export async function resetRateLimitStores(): Promise<void> {
  stores.clear();
  const store = rateLimitStore ?? getRateLimitStore();
  await store.resetAll();
}

export async function closeRateLimitStores(): Promise<void> {
  stores.clear();
  if (rateLimitStore) {
    await rateLimitStore.close();
    rateLimitStore = null;
  }

  if (redisClient) {
    await redisClient.quit();
    redisClient = null;
  }
}
