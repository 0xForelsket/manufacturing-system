import { Redis } from "ioredis";
import { getRedisConnectionOptions } from "./redis-connection.js";

let redisClient: Redis | null = null;

export function getRedisClient(): Redis {
  if (!redisClient) {
    redisClient = new Redis(getRedisConnectionOptions());
  }

  return redisClient;
}

export async function pingRedisWithTimeout(
  timeoutMs: number
): Promise<{ healthy: boolean; latencyMs: number; error?: string }> {
  const startedAt = Date.now();
  const client = getRedisClient();
  const timeoutError = new Error(`Redis ping timeout after ${timeoutMs}ms`);

  try {
    await Promise.race([
      client.ping(),
      new Promise((_, reject) => {
        const timer = setTimeout(() => reject(timeoutError), timeoutMs);
        timer.unref();
      })
    ]);

    return {
      healthy: true,
      latencyMs: Date.now() - startedAt
    };
  } catch (error) {
    return {
      healthy: false,
      latencyMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message : "Unknown Redis health error"
    };
  }
}

export async function closeRedisClient(): Promise<void> {
  if (!redisClient) {
    return;
  }

  await redisClient.quit();
  redisClient = null;
}
