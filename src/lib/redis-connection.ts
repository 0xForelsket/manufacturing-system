import { env } from "../config.js";

export interface RedisConnectionOptions {
  host: string;
  port: number;
  username?: string;
  password?: string;
  maxRetriesPerRequest: null;
}

export function getRedisConnectionOptions(): RedisConnectionOptions {
  const parsed = new URL(env.REDIS_URL);

  return {
    host: parsed.hostname,
    port: Number(parsed.port || 6379),
    username: parsed.username || undefined,
    password: parsed.password || undefined,
    maxRetriesPerRequest: null
  };
}
