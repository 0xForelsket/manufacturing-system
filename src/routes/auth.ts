import { Request, Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { AppError } from "../lib/errors.js";
import { createSessionTokens, revokeSession, rotateSessionTokens } from "../services/session-service.js";
import { createAuditEvent } from "../services/audit-service.js";
import { authenticate } from "../middleware/auth.js";
import { requireAuthContext } from "../auth/permissions.js";
import { hashSecret, needsSecretRehash, verifySecret } from "../auth/secret.js";
import { env } from "../config.js";
import { loginRateLimit } from "../middleware/rate-limit-policies.js";

const loginBodySchema = z.object({
  email: z.string().email(),
  secret: z.string().min(1)
});

const refreshBodySchema = z.object({
  refreshToken: z.string().min(32)
});

const logoutBodySchema = z
  .object({
    refreshToken: z.string().min(32).optional()
  })
  .optional();

function getRequestMetadata(req: Request): { ipAddress?: string; userAgent?: string } {
  return {
    ipAddress: req.ip ?? "unknown",
    userAgent: req.get("user-agent") ?? undefined
  };
}

function addMinutes(base: Date, minutes: number): Date {
  return new Date(base.getTime() + minutes * 60 * 1000);
}

function isLocked(lockedUntil: Date | null): boolean {
  return Boolean(lockedUntil && lockedUntil > new Date());
}

export const authRouter = Router();

authRouter.post("/auth/login", loginRateLimit, async (req, res, next) => {
  try {
    const body = loginBodySchema.parse(req.body);

    const user = await prisma.user.findUnique({
      where: { email: body.email },
      include: { scopes: true }
    });

    if (!user) {
      throw new AppError(401, "INVALID_CREDENTIALS", "Invalid credentials");
    }

    if (isLocked(user.loginLockedUntil)) {
      throw new AppError(423, "ACCOUNT_LOCKED", "Account is temporarily locked due to failed login attempts");
    }

    const credentialsValid = await verifySecret(body.secret, user.authSecret);

    if (!credentialsValid) {
      const nextAttempts = user.loginFailedAttempts + 1;
      const reachedThreshold = nextAttempts >= env.AUTH_LOGIN_MAX_ATTEMPTS;
      const lockedUntil = reachedThreshold ? addMinutes(new Date(), env.AUTH_LOGIN_LOCKOUT_MINUTES) : null;

      await prisma.user.update({
        where: { id: user.id },
        data: {
          loginFailedAttempts: reachedThreshold ? 0 : nextAttempts,
          loginLockedUntil: lockedUntil
        }
      });

      await createAuditEvent(prisma, {
        actorUserId: user.id,
        action: "auth.login_failed",
        entityType: "user",
        entityId: user.id,
        metadata: {
          failedAttempts: nextAttempts,
          lockedUntil: lockedUntil?.toISOString() ?? null
        }
      });

      throw new AppError(401, "INVALID_CREDENTIALS", "Invalid credentials");
    }

    const userUpdates: {
      loginFailedAttempts?: number;
      loginLockedUntil?: null;
      authSecret?: string;
    } = {};

    if (user.loginFailedAttempts > 0 || user.loginLockedUntil) {
      userUpdates.loginFailedAttempts = 0;
      userUpdates.loginLockedUntil = null;
    }

    if (needsSecretRehash(user.authSecret)) {
      userUpdates.authSecret = await hashSecret(body.secret);
    }

    const normalizedUser =
      Object.keys(userUpdates).length > 0
        ? await prisma.user.update({
            where: { id: user.id },
            data: userUpdates,
            include: { scopes: true }
          })
        : user;

    const session = await createSessionTokens(prisma, normalizedUser, getRequestMetadata(req));

    await createAuditEvent(prisma, {
      actorUserId: normalizedUser.id,
      action: "auth.login",
      entityType: "user",
      entityId: normalizedUser.id,
      metadata: {
        sessionId: session.sessionId
      }
    });

    res.status(200).json(session);
  } catch (error) {
    next(error);
  }
});

authRouter.post("/auth/refresh", async (req, res, next) => {
  try {
    const body = refreshBodySchema.parse(req.body);
    const session = await rotateSessionTokens(prisma, body.refreshToken, getRequestMetadata(req));

    await createAuditEvent(prisma, {
      actorUserId: session.user.id,
      action: "auth.refresh",
      entityType: "session",
      entityId: session.sessionId,
      metadata: {}
    });

    res.status(200).json(session);
  } catch (error) {
    next(error);
  }
});

authRouter.get("/auth/me", authenticate, async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    res.status(200).json({
      sessionId: auth.sessionId,
      user: auth.user,
      scopes: auth.scopes
    });
  } catch (error) {
    next(error);
  }
});

authRouter.post("/auth/logout", authenticate, async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    logoutBodySchema.parse(req.body);

    await revokeSession(prisma, auth.sessionId);

    await createAuditEvent(prisma, {
      actorUserId: auth.user.id,
      action: "auth.logout",
      entityType: "session",
      entityId: auth.sessionId,
      metadata: {}
    });

    res.status(204).send();
  } catch (error) {
    next(error);
  }
});
