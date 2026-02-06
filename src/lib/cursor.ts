import { z } from "zod";
import { AppError } from "./errors.js";

function decodeBase64Url(value: string): string {
  try {
    return Buffer.from(value, "base64url").toString("utf8");
  } catch {
    throw new AppError(400, "INVALID_CURSOR", "Cursor is invalid");
  }
}

export function encodeCursorToken(payload: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeCursorToken<T>(token: string, schema: z.ZodType<T>): T {
  try {
    const decoded = decodeBase64Url(token);
    const parsed = JSON.parse(decoded) as unknown;
    return schema.parse(parsed);
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    throw new AppError(400, "INVALID_CURSOR", "Cursor is invalid");
  }
}

export interface CursorPage {
  hasMore: boolean;
  nextCursor: string | null;
}
