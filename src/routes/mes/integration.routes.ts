import express, { Router } from "express";
import { assertLineScope, requireAuthContext } from "../../auth/permissions.js";
import { requirePermission } from "../../middleware/rbac.js";
import {
  getIntegrationReconciliation,
  listIntegrationSyncJobs,
  queueIntegrationSync,
  retryIntegrationSync
} from "../../services/mes/integration-service.js";
import {
  integrationCreateBodySchema,
  integrationJobParamsSchema,
  integrationListQuerySchema,
  integrationReconciliationQuerySchema
} from "./schemas.js";

export const integrationRoutes = Router();
const integrationSyncJsonParser = express.json({ limit: "256kb" });

integrationRoutes.post("/mes/integration-sync", integrationSyncJsonParser, requirePermission("mes:manage"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = integrationCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    const created = await queueIntegrationSync({
      actorUserId: auth.user.id,
      line: body.line,
      system: body.system,
      direction: body.direction,
      entityType: body.entityType,
      entityId: body.entityId,
      workOrderId: body.workOrderId,
      payload: body.payload
    });

    res.status(201).json({
      jobId: created.id,
      line: created.line,
      system: created.system,
      direction: created.direction,
      status: created.status,
      entityType: created.entityType,
      entityId: created.entityId,
      workOrderId: created.workOrderId,
      payload: created.payload,
      attemptCount: created.attemptCount,
      nextRetryAt: created.nextRetryAt,
      lastError: created.lastError,
      createdAt: created.createdAt,
      updatedAt: created.updatedAt
    });
  } catch (error) {
    next(error);
  }
});

integrationRoutes.get("/mes/integration-sync", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = integrationListQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    const items = await listIntegrationSyncJobs({
      line: query.line,
      system: query.system,
      status: query.status,
      limit: query.limit
    });

    res.status(200).json({
      items: items.map((item) => ({
        jobId: item.id,
        line: item.line,
        system: item.system,
        direction: item.direction,
        status: item.status,
        entityType: item.entityType,
        entityId: item.entityId,
        workOrderId: item.workOrderId,
        payload: item.payload,
        attemptCount: item.attemptCount,
        nextRetryAt: item.nextRetryAt,
        lastError: item.lastError,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt
      }))
    });
  } catch (error) {
    next(error);
  }
});

integrationRoutes.get("/mes/integration-sync/reconciliation", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = integrationReconciliationQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    const reconciliation = await getIntegrationReconciliation({
      line: query.line,
      system: query.system,
      windowMinutes: query.windowMinutes
    });

    res.status(200).json({
      line: reconciliation.line,
      system: reconciliation.system,
      windowMinutes: reconciliation.windowMinutes,
      summary: reconciliation.summary,
      failedJobs: reconciliation.failedJobs.map((job) => ({
        jobId: job.id,
        system: job.system,
        direction: job.direction,
        entityType: job.entityType,
        entityId: job.entityId,
        status: job.status,
        attemptCount: job.attemptCount,
        nextRetryAt: job.nextRetryAt,
        lastError: job.lastError,
        updatedAt: job.updatedAt
      }))
    });
  } catch (error) {
    next(error);
  }
});

integrationRoutes.patch("/mes/integration-sync/:jobId/retry", requirePermission("mes:manage"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { jobId } = integrationJobParamsSchema.parse(req.params);

    const updated = await retryIntegrationSync({
      actorUserId: auth.user.id,
      jobId,
      assertLineAccess: (line) => assertLineScope(req, line)
    });

    res.status(200).json({
      jobId: updated.id,
      line: updated.line,
      system: updated.system,
      direction: updated.direction,
      status: updated.status,
      entityType: updated.entityType,
      entityId: updated.entityId,
      workOrderId: updated.workOrderId,
      payload: updated.payload,
      attemptCount: updated.attemptCount,
      nextRetryAt: updated.nextRetryAt,
      lastError: updated.lastError,
      createdAt: updated.createdAt,
      updatedAt: updated.updatedAt
    });
  } catch (error) {
    next(error);
  }
});
