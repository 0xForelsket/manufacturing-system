import { Router } from "express";
import { getReadinessReport } from "../services/health-service.js";
import { metricsContentType, metricsPayload } from "../services/metrics-service.js";

export const healthRouter = Router();

healthRouter.get("/health", (_req, res) => {
  res.json({ status: "ok", time: new Date().toISOString() });
});

healthRouter.get("/health/ready", async (_req, res, next) => {
  try {
    const report = await getReadinessReport();
    const statusCode = report.status === "not_ready" ? 503 : 200;
    res.status(statusCode).json(report);
  } catch (error) {
    next(error);
  }
});

healthRouter.get("/metrics", async (_req, res, next) => {
  try {
    res.setHeader("content-type", metricsContentType());
    res.status(200).send(await metricsPayload());
  } catch (error) {
    next(error);
  }
});
