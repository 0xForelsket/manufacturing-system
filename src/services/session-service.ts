import { PrismaClient, ScopeType } from "@prisma/client";
import { randomBytes } from "node:crypto";
import { env } from "../config.js";
import { AppError } from "../lib/errors.js";
import { sha256 } from "../lib/hash.js";
import { issueAccessToken } from "../auth/tokens.js";
import { listRolePermissions } from "../auth/permissions.js";
import type { Permission } from "../auth/types.js";

interface SessionMetadata {
  ipAddress?: string;
  userAgent?: string;
}

interface SessionUserShape {
  id: string;
  email: string;
  displayName: string;
  role: string;
  permissions: Permission[];
  scopes: Array<{
    scopeType: ScopeType;
    scopeValue: string;
  }>;
}

export interface SessionTokenBundle {
  tokenType: "Bearer";
  accessToken: string;
  accessTokenExpiresAt: Date;
  refreshToken: string;
  refreshTokenExpiresAt: Date;
  sessionId: string;
  user: SessionUserShape;
}

function getRefreshTokenExpiry(baseTime: Date): Date {
  return new Date(baseTime.getTime() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
}

function createRawRefreshToken(): string {
  return randomBytes(48).toString("base64url");
}

function toSessionUserShape(user: {
  id: string;
  email: string;
  displayName: string;
  role: string;
  scopes: Array<{ scopeType: ScopeType; scopeValue: string }>;
}): SessionUserShape {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    permissions: listRolePermissions(user.role),
    scopes: user.scopes
  };
}

export async function createSessionTokens(
  prisma: PrismaClient,
  user: {
    id: string;
    email: string;
    displayName: string;
    role: string;
    scopes: Array<{ scopeType: ScopeType; scopeValue: string }>;
  },
  metadata: SessionMetadata
): Promise<SessionTokenBundle> {
  const now = new Date();
  const refreshTokenExpiresAt = getRefreshTokenExpiry(now);
  const refreshToken = createRawRefreshToken();

  const session = await prisma.$transaction(async (tx) => {
    const createdSession = await tx.authSession.create({
      data: {
        userId: user.id,
        expiresAt: refreshTokenExpiresAt,
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent
      }
    });

    await tx.refreshToken.create({
      data: {
        sessionId: createdSession.id,
        tokenHash: sha256(refreshToken),
        expiresAt: refreshTokenExpiresAt
      }
    });

    return createdSession;
  });

  const access = await issueAccessToken({
    userId: user.id,
    sessionId: session.id,
    role: user.role,
    email: user.email,
    displayName: user.displayName
  });

  return {
    tokenType: "Bearer",
    accessToken: access.token,
    accessTokenExpiresAt: access.expiresAt,
    refreshToken,
    refreshTokenExpiresAt,
    sessionId: session.id,
    user: toSessionUserShape(user)
  };
}

export async function rotateSessionTokens(
  prisma: PrismaClient,
  refreshToken: string,
  metadata: SessionMetadata
): Promise<SessionTokenBundle> {
  const now = new Date();
  const tokenHash = sha256(refreshToken);

  const rotated = await prisma.$transaction(async (tx) => {
    const existing = await tx.refreshToken.findUnique({
      where: { tokenHash },
      include: {
        session: {
          include: {
            user: {
              include: {
                scopes: true
              }
            }
          }
        }
      }
    });

    if (!existing) {
      throw new AppError(401, "INVALID_REFRESH_TOKEN", "Refresh token is invalid");
    }

    if (existing.revokedAt) {
      throw new AppError(401, "INVALID_REFRESH_TOKEN", "Refresh token has already been used or revoked");
    }

    if (existing.expiresAt <= now) {
      throw new AppError(401, "INVALID_REFRESH_TOKEN", "Refresh token has expired");
    }

    if (existing.session.revokedAt || existing.session.expiresAt <= now) {
      throw new AppError(401, "INVALID_REFRESH_TOKEN", "Session is no longer active");
    }

    const nextRefreshToken = createRawRefreshToken();
    const nextRefreshTokenExpiresAt = getRefreshTokenExpiry(now);

    await tx.refreshToken.update({
      where: { id: existing.id },
      data: { revokedAt: now }
    });

    await tx.refreshToken.create({
      data: {
        sessionId: existing.sessionId,
        tokenHash: sha256(nextRefreshToken),
        expiresAt: nextRefreshTokenExpiresAt
      }
    });

    await tx.authSession.update({
      where: { id: existing.sessionId },
      data: {
        lastRefreshedAt: now,
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent
      }
    });

    return {
      sessionId: existing.sessionId,
      user: existing.session.user,
      refreshToken: nextRefreshToken,
      refreshTokenExpiresAt: nextRefreshTokenExpiresAt
    };
  });

  const access = await issueAccessToken({
    userId: rotated.user.id,
    sessionId: rotated.sessionId,
    role: rotated.user.role,
    email: rotated.user.email,
    displayName: rotated.user.displayName
  });

  return {
    tokenType: "Bearer",
    accessToken: access.token,
    accessTokenExpiresAt: access.expiresAt,
    refreshToken: rotated.refreshToken,
    refreshTokenExpiresAt: rotated.refreshTokenExpiresAt,
    sessionId: rotated.sessionId,
    user: toSessionUserShape(rotated.user)
  };
}

export async function revokeSession(prisma: PrismaClient, sessionId: string): Promise<void> {
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    await tx.authSession.updateMany({
      where: {
        id: sessionId,
        revokedAt: null
      },
      data: {
        revokedAt: now
      }
    });

    await tx.refreshToken.updateMany({
      where: {
        sessionId,
        revokedAt: null
      },
      data: {
        revokedAt: now
      }
    });
  });
}
