import { randomUUID } from "node:crypto";
import { pinoHttp } from "pino-http";
import type { NextFunction, Request, Response } from "express";
import { logger } from "../lib/logger.js";

const httpLogger = pinoHttp({
  logger,
  quietReqLogger: true,
  genReqId(req: Request, res: Response) {
    const incoming = req.headers["x-request-id"];
    const requestId =
      typeof incoming === "string"
        ? incoming
        : Array.isArray(incoming) && incoming[0]
          ? incoming[0]
          : randomUUID();

    req.requestId = requestId;
    res.setHeader("x-request-id", requestId);
    return requestId;
  },
  customLogLevel(_req: Request, res: Response, error?: Error) {
    if (error || res.statusCode >= 500) {
      return "error";
    }
    if (res.statusCode >= 400) {
      return "warn";
    }
    return "info";
  },
  serializers: {
    req(request: Request) {
      return {
        id: request.requestId,
        method: request.method,
        url: request.url,
        remoteAddress: request.ip
      };
    },
    res(response: Response) {
      return {
        statusCode: response.statusCode
      };
    }
  }
});

export function requestLoggingMiddleware(req: Request, res: Response, next: NextFunction): void {
  httpLogger(req, res, next);
}
