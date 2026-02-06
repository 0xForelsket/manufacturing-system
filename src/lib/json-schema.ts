import { z } from "zod";

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

interface BoundedJsonObjectOptions {
  fieldName: string;
  maxBytes: number;
}

export function boundedJsonObjectSchema(options: BoundedJsonObjectOptions) {
  return z.unknown().superRefine((value, ctx) => {
    if (!isPlainObject(value)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `${options.fieldName} must be a JSON object`
      });
      return;
    }

    let serialized: string;
    try {
      serialized = JSON.stringify(value);
    } catch {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `${options.fieldName} must be valid JSON`
      });
      return;
    }

    const sizeBytes = Buffer.byteLength(serialized, "utf8");
    if (sizeBytes > options.maxBytes) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `${options.fieldName} exceeds ${options.maxBytes} bytes`
      });
    }
  }).transform((value) => value as Record<string, unknown>);
}
