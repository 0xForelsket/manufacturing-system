import { describe, expect, it } from "vitest";
import { AppError } from "../../../src/lib/errors.js";

describe("AppError", () => {
  it("sets stable error shape and prototype", () => {
    const error = new AppError(409, "TEST_CONFLICT", "Conflict happened", { reason: "demo" });

    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(AppError);
    expect(error.name).toBe("AppError");
    expect(error.statusCode).toBe(409);
    expect(error.code).toBe("TEST_CONFLICT");
    expect(error.details).toEqual({ reason: "demo" });
  });
});
