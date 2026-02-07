import { IntegrationSyncStatus, Prisma } from "@prisma/client";
import { Router } from "express";
import { assertLineScope, requireAuthContext } from "../../auth/permissions.js";
import { AppError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { requirePermission } from "../../middleware/rbac.js";
import { createAuditEvent } from "../../services/audit-service.js";
import {
  integrationCreateBodySchema,
  integrationJobParamsSchema,
  integrationListQuerySchema,
  integrationReconciliationQuerySchema
} from "../mes.js";

export const integrationRoutes = Router();
const mesRouter = integrationRoutes;

mesRouter.post("/mes/integration-sync", requirePermission("mes:manage"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = integrationCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    if (body.workOrderId) {
      const workOrder = await prisma.workOrder.findUnique({
        where: { id: body.workOrderId },
        select: {
          line: true
        }
      });
      if (!workOrder) {
        throw new AppError(404, "WORK_ORDER_NOT_FOUND", `Work order ${body.workOrderId} not found`);
      }
      if (workOrder.line !== body.line) {
        throw new AppError(409, "WORK_ORDER_LINE_MISMATCH", `Work order ${body.workOrderId} is assigned to ${workOrder.line}, not ${body.line}`);
      }
    }

    const created = await prisma.$transaction(async (tx) => {
      const job = await tx.integrationSyncJob.create({
        data: {
          line: body.line,
          system: body.system.trim(),
          direction: body.direction.trim(),
          entityType: body.entityType.trim(),
          entityId: body.entityId.trim(),
          workOrderId: body.workOrderId,
          payload: body.payload as Prisma.InputJsonValue | undefined,
          status: IntegrationSyncStatus.queued,
          triggeredByUserId: auth.user.id
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "mes.integration_sync_queued",
        entityType: "integration_sync_job",
        entityId: job.id,
        metadata: {
          line: job.line,
          system: job.system,
          entityType: job.entityType,
          entityId: job.entityId
        }
      });

      return job;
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

mesRouter.get("/mes/integration-sync", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = integrationListQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    const items = await prisma.integrationSyncJob.findMany({
      where: {
        line: query.line,
        system: query.system,
        status: query.status
      },
      orderBy: { createdAt: "desc" },
      take: query.limit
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

mesRouter.get("/mes/integration-sync/reconciliation", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = integrationReconciliationQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    const windowStart = new Date(Date.now() - query.windowMinutes * 60_000);

    const [counts, failedJobs] = await Promise.all([
      prisma.integrationSyncJob.groupBy({
        by: ["status"],
        where: {
          line: query.line,
          system: query.system,
          createdAt: {
            gte: windowStart
          }
        },
        _count: {
          _all: true
        }
      }),
      prisma.integrationSyncJob.findMany({
        where: {
          line: query.line,
          system: query.system,
          status: IntegrationSyncStatus.failed,
          createdAt: {
            gte: windowStart
          }
        },
        orderBy: { updatedAt: "desc" },
        take: 25
      })
    ]);

    const summary = {
      queued: 0,
      processing: 0,
      completed: 0,
      failed: 0
    };

    for (const row of counts) {
      summary[row.status] = row._count._all;
    }

    res.status(200).json({
      line: query.line,
      system: query.system ?? null,
      windowMinutes: query.windowMinutes,
      summary,
      failedJobs: failedJobs.map((job) => ({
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

mesRouter.patch("/mes/integration-sync/:jobId/retry", requirePermission("mes:manage"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { jobId } = integrationJobParamsSchema.parse(req.params);

    const existing = await prisma.integrationSyncJob.findUnique({
      where: { id: jobId }
    });

    if (!existing) {
      throw new AppError(404, "INTEGRATION_SYNC_JOB_NOT_FOUND", `Integration sync job ${jobId} not found`);
    }

    assertLineScope(req, existing.line);

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.integrationSyncJob.update({
        where: { id: existing.id },
        data: {
          status: IntegrationSyncStatus.queued,
          attemptCount: {
            increment: 1
          },
          nextRetryAt: null,
          lastError: null,
          triggeredByUserId: auth.user.id
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "mes.integration_sync_retried",
        entityType: "integration_sync_job",
        entityId: next.id,
        metadata: {
          line: next.line,
          system: next.system,
          attemptCount: next.attemptCount
        }
      });

      return next;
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
