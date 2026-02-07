import cors from "cors";
import express from "express";
import helmet from "helmet";
import type { IncomingMessage } from "node:http";
import { env } from "./config.js";
import { healthRouter } from "./routes/health.js";
import { authRouter } from "./routes/auth.js";
import { workInstructionRouter } from "./routes/work-instructions.js";
import { auditRouter } from "./routes/audit.js";
import { skillsRouter } from "./routes/skills.js";
import { mesRouter } from "./routes/mes/index.js";
import { errorHandler, notFoundHandler } from "./middleware/error-handler.js";
import { authenticate } from "./middleware/auth.js";
import { requestLoggingMiddleware } from "./middleware/request-logging.js";
import { httpMetricsMiddleware } from "./services/metrics-service.js";

export const app = express();

const corsOrigins = env.CORS_ORIGIN.split(",")
  .map((origin) => origin.trim())
  .filter((origin) => origin.length > 0);
const corsOriginSet = new Set(corsOrigins);

function getRequestPath(req: IncomingMessage): string {
  return (req.url ?? "").split("?")[0] ?? "";
}

function isLargeJsonRoute(req: IncomingMessage): boolean {
  if ((req.method ?? "").toUpperCase() !== "POST") {
    return false;
  }

  const path = getRequestPath(req);

  if (/^\/api\/v1\/work-instructions\/[^/]+\/publish$/.test(path)) {
    return true;
  }

  return path === "/api/v1/mes/integration-sync";
}

function shouldUseDefaultJsonParser(req: IncomingMessage): boolean {
  const contentType = req.headers["content-type"];
  const contentTypes = Array.isArray(contentType)
    ? contentType
    : typeof contentType === "string"
      ? [contentType]
      : [];
  const isJsonContentType = contentTypes.some((value) => /(application\/json|application\/[\w.+-]+\+json)/i.test(value));

  return isJsonContentType && !isLargeJsonRoute(req);
}

app.disable("x-powered-by");
app.use(helmet());
app.use(
  cors({
    origin(origin, callback) {
      if (!origin || corsOriginSet.has(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error(`Origin ${origin} is not allowed by CORS`));
    },
    credentials: true
  })
);
app.use(requestLoggingMiddleware);
app.use(httpMetricsMiddleware);
app.use(express.json({ limit: "100kb", type: shouldUseDefaultJsonParser }));

app.use("/api/v1", healthRouter);
app.use("/api/v1", authRouter);
app.use("/api/v1", authenticate);
app.use("/api/v1", workInstructionRouter);
app.use("/api/v1", skillsRouter);
app.use("/api/v1", mesRouter);
app.use("/api/v1", auditRouter);

app.use(notFoundHandler);
app.use(errorHandler);
