import { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { AppError } from "../lib/errors.js";
import { logger } from "../lib/logger.js";

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({
    error: {
      code: "NOT_FOUND",
      message: `No route for ${req.method} ${req.path}`
    }
  });
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  const request = _req;
  const context = {
    requestId: request.requestId ?? null,
    method: request.method,
    path: request.path
  };

  if (
    typeof err === "object" &&
    err !== null &&
    "type" in err &&
    (err as { type?: unknown }).type === "entity.too.large"
  ) {
    logger.warn(
      {
        ...context,
        code: "PAYLOAD_TOO_LARGE"
      },
      "Request payload exceeded configured limit"
    );
    res.status(413).json({
      error: {
        code: "PAYLOAD_TOO_LARGE",
        message: "Request payload exceeded configured limit"
      }
    });
    return;
  }

  if (
    err instanceof SyntaxError &&
    typeof err === "object" &&
    err !== null &&
    "status" in err &&
    (err as { status?: unknown }).status === 400 &&
    "body" in err
  ) {
    logger.warn(
      {
        ...context,
        code: "INVALID_JSON_BODY"
      },
      "Request body is not valid JSON"
    );
    res.status(400).json({
      error: {
        code: "INVALID_JSON_BODY",
        message: "Request body is not valid JSON"
      }
    });
    return;
  }

  if (err instanceof ZodError) {
    logger.warn(
      {
        ...context,
        code: "VALIDATION_ERROR",
        details: err.flatten()
      },
      "Request validation failed"
    );
    res.status(422).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Request validation failed",
        details: err.flatten()
      }
    });
    return;
  }

  if (err instanceof AppError) {
    const level = err.statusCode >= 500 ? "error" : "warn";
    logger[level](
      {
        ...context,
        statusCode: err.statusCode,
        code: err.code,
        details: err.details ?? null
      },
      err.message
    );
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        details: err.details ?? []
      }
    });
    return;
  }

  logger.error(
    {
      ...context,
      error: err instanceof Error ? { name: err.name, message: err.message, stack: err.stack } : err
    },
    "Unexpected server error"
  );
  res.status(500).json({
    error: {
      code: "INTERNAL_ERROR",
      message: "Unexpected server error"
    }
  });
}
