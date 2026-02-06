import express, { Request } from "express";
import { Redis } from "ioredis";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { env } from "../src/config.js";
import { getRedisConnectionOptions } from "../src/lib/redis-connection.js";
import { errorHandler } from "../src/middleware/error-handler.js";
import { closeRateLimitStores, createRateLimiter, resetRateLimitStores } from "../src/middleware/rate-limit.js";

const redisIntegrationEnabled = process.env.REDIS_INTEGRATION === "1" && env.RATE_LIMIT_DRIVER === "redis";
const describeRedis = redisIntegrationEnabled ? describe : describe.skip;

describeRedis("Redis rate-limit integration", () => {
  let redis: Redis;

  beforeAll(async () => {
    redis = new Redis(getRedisConnectionOptions());
    await resetRateLimitStores();
  });

  afterAll(async () => {
    await resetRateLimitStores();
    await closeRateLimitStores();
    await redis.quit();
  });

  it("stores counters in Redis and enforces limits across app instances", async () => {
    const limiterName = "redis-login-integration";
    const limiter = createRateLimiter({
      name: limiterName,
      max: 2,
      windowMs: 60_000,
      keyGenerator: (req: Request) => {
        const ip = req.ip ?? req.socket.remoteAddress ?? "unknown";
        const email = typeof (req.body as { email?: unknown } | undefined)?.email === "string"
          ? (req.body as { email: string }).email
          : "unknown";
        return `${ip}:${email}`;
      }
    });

    const appA = express();
    appA.set("trust proxy", true);
    appA.use(express.json());
    appA.post("/auth/login", limiter, (_req, res) => {
      res.status(200).json({ ok: true, instance: "A" });
    });
    appA.use(errorHandler);

    const appB = express();
    appB.set("trust proxy", true);
    appB.use(express.json());
    appB.post("/auth/login", limiter, (_req, res) => {
      res.status(200).json({ ok: true, instance: "B" });
    });
    appB.use(errorHandler);

    const ip = "10.9.8.7";
    const email = "operator1@factory.local";

    await request(appA)
      .post("/auth/login")
      .set("X-Forwarded-For", ip)
      .send({ email })
      .expect(200);

    await request(appB)
      .post("/auth/login")
      .set("X-Forwarded-For", ip)
      .send({ email })
      .expect(200);

    const blocked = await request(appA)
      .post("/auth/login")
      .set("X-Forwarded-For", ip)
      .send({ email })
      .expect(429);

    expect(blocked.body.error.code).toBe("RATE_LIMITED");
    expect(Number(blocked.headers["retry-after"])).toBeGreaterThanOrEqual(1);

    const redisKey = `${env.RATE_LIMIT_REDIS_PREFIX}:${limiterName}:${ip}:${email}`;
    const current = await redis.get(redisKey);
    const ttlMs = await redis.pttl(redisKey);

    expect(current).toBe("2");
    expect(ttlMs).toBeGreaterThan(0);
  });
});
