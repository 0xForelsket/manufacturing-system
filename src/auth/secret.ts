import bcrypt from "bcryptjs";
import { env } from "../config.js";

function isBcryptHash(value: string): boolean {
  return value.startsWith("$2a$") || value.startsWith("$2b$") || value.startsWith("$2y$");
}

export async function hashSecret(secret: string): Promise<string> {
  return bcrypt.hash(secret, env.AUTH_BCRYPT_ROUNDS);
}

export async function verifySecret(secret: string, storedSecret: string): Promise<boolean> {
  if (isBcryptHash(storedSecret)) {
    return bcrypt.compare(secret, storedSecret);
  }

  // Backward-compatible fallback for legacy seeded plain values.
  return secret === storedSecret;
}

export function needsSecretRehash(storedSecret: string): boolean {
  return !isBcryptHash(storedSecret);
}
