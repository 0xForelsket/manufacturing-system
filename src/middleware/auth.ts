import { NextFunction, Request, Response } from "express";
import { prisma } from "../lib/prisma.js";
import { AppError } from "../lib/errors.js";
import { verifyAccessToken } from "../auth/tokens.js";
import { listRolePermissions } from "../auth/permissions.js";

function parseAuthorizationHeader(header?: string): string {
  if (!header) {
    throw new AppError(401, "UNAUTHORIZED", "Missing Authorization header");
  }

  const [scheme, token] = header.split(" ");
  if (!scheme || !token || scheme.toLowerCase() !== "bearer") {
    throw new AppError(401, "UNAUTHORIZED", "Authorization header must use Bearer token");
  }

  if (!token.trim()) {
    throw new AppError(401, "UNAUTHORIZED", "Bearer token is missing");
  }

  return token;
}

export async function authenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const token = parseAuthorizationHeader(req.header("authorization"));
    const claims = await verifyAccessToken(token);

    const session = await prisma.authSession.findUnique({
      where: { id: claims.sid },
      include: {
        user: {
          include: {
            scopes: true
          }
        }
      }
    });

    if (!session || session.revokedAt || session.expiresAt <= new Date()) {
      throw new AppError(401, "UNAUTHORIZED", "Session is not active");
    }

    if (session.user.id !== claims.sub) {
      throw new AppError(401, "UNAUTHORIZED", "Token subject does not match session owner");
    }

    req.auth = {
      sessionId: session.id,
      user: {
        id: session.user.id,
        email: session.user.email,
        displayName: session.user.displayName,
        role: session.user.role,
        permissions: listRolePermissions(session.user.role)
      },
      scopes: session.user.scopes.map((scope) => ({
        scopeType: scope.scopeType,
        scopeValue: scope.scopeValue
      }))
    };

    next();
  } catch (error) {
    next(error);
  }
}
