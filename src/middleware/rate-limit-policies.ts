import { Request } from "express";
import { env } from "../config.js";
import { createRateLimiter } from "./rate-limit.js";

function normalizeEmail(value: unknown): string {
  if (typeof value !== "string") {
    return "unknown";
  }
  return value.trim().toLowerCase() || "unknown";
}

export const loginRateLimit = createRateLimiter({
  name: "login",
  max: env.LOGIN_RATE_LIMIT_MAX,
  windowMs: env.LOGIN_RATE_LIMIT_WINDOW_SECONDS * 1000,
  keyGenerator: (req: Request) => {
    const ip = req.ip ?? req.socket.remoteAddress ?? "unknown";
    const email = normalizeEmail((req.body as { email?: unknown } | undefined)?.email);
    return `${ip}:${email}`;
  }
});

export const signatureReauthRateLimit = createRateLimiter({
  name: "signature-reauth",
  max: env.SIGNATURE_RATE_LIMIT_MAX,
  windowMs: env.SIGNATURE_RATE_LIMIT_WINDOW_SECONDS * 1000,
  keyGenerator: (req: Request) => {
    const ip = req.ip ?? req.socket.remoteAddress ?? "unknown";
    const userId = req.auth?.user.id ?? "anonymous";
    return `${ip}:${userId}`;
  }
});
