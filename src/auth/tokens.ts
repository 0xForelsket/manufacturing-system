import { JWTPayload, SignJWT, jwtVerify } from "jose";
import { env } from "../config.js";
import { AppError } from "../lib/errors.js";

const secretKey = new TextEncoder().encode(env.AUTH_JWT_SECRET);

export interface AccessTokenClaims extends JWTPayload {
  typ: "access";
  sub: string;
  sid: string;
  role: string;
  email: string;
  name: string;
}

interface AccessTokenInput {
  userId: string;
  sessionId: string;
  role: string;
  email: string;
  displayName: string;
}

export async function issueAccessToken(input: AccessTokenInput): Promise<{ token: string; expiresAt: Date }> {
  const issuedAt = new Date();
  const expiresAt = new Date(issuedAt.getTime() + env.ACCESS_TOKEN_TTL_MINUTES * 60 * 1000);

  const token = await new SignJWT({
    typ: "access",
    role: input.role,
    email: input.email,
    name: input.displayName,
    sid: input.sessionId
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(input.userId)
    .setIssuedAt(Math.floor(issuedAt.getTime() / 1000))
    .setExpirationTime(Math.floor(expiresAt.getTime() / 1000))
    .sign(secretKey);

  return { token, expiresAt };
}

export async function verifyAccessToken(token: string): Promise<AccessTokenClaims> {
  try {
    const { payload } = await jwtVerify(token, secretKey, {
      algorithms: ["HS256"]
    });

    if (payload.typ !== "access") {
      throw new AppError(401, "UNAUTHORIZED", "Invalid token type");
    }

    if (typeof payload.sub !== "string" || typeof payload.sid !== "string") {
      throw new AppError(401, "UNAUTHORIZED", "Invalid token payload");
    }

    if (typeof payload.role !== "string" || typeof payload.email !== "string" || typeof payload.name !== "string") {
      throw new AppError(401, "UNAUTHORIZED", "Invalid token payload");
    }

    return payload as AccessTokenClaims;
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }

    throw new AppError(401, "UNAUTHORIZED", "Invalid or expired access token");
  }
}
