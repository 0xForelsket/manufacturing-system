import { IntegrationSyncStatus, Prisma } from "@prisma/client";
import { AppError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { createAuditEvent } from "../audit-service.js";

export interface QueueIntegrationSyncInput {
  actorUserId: string;
  line: string;
  system: string;
  direction: string;
  entityType: string;
  entityId: string;
  workOrderId?: string;
  payload?: Record<string, unknown>;
}

export async function queueIntegrationSync(input: QueueIntegrationSyncInput) {
  if (input.workOrderId) {
    const workOrder = await prisma.workOrder.findUnique({
      where: { id: input.workOrderId },
      select: {
        line: true
      }
    });
    if (!workOrder) {
      throw new AppError(404, "WORK_ORDER_NOT_FOUND", `Work order ${input.workOrderId} not found`);
    }
    if (workOrder.line !== input.line) {
      throw new AppError(409, "WORK_ORDER_LINE_MISMATCH", `Work order ${input.workOrderId} is assigned to ${workOrder.line}, not ${input.line}`);
    }
  }

  return prisma.$transaction(async (tx) => {
    const job = await tx.integrationSyncJob.create({
      data: {
        line: input.line,
        system: input.system.trim(),
        direction: input.direction.trim(),
        entityType: input.entityType.trim(),
        entityId: input.entityId.trim(),
        workOrderId: input.workOrderId,
        payload: input.payload as Prisma.InputJsonValue | undefined,
        status: IntegrationSyncStatus.queued,
        triggeredByUserId: input.actorUserId
      }
    });

    await createAuditEvent(tx, {
      actorUserId: input.actorUserId,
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
}

export interface ListIntegrationSyncInput {
  line: string;
  system?: string;
  status?: IntegrationSyncStatus;
  limit: number;
}

export function listIntegrationSyncJobs(input: ListIntegrationSyncInput) {
  return prisma.integrationSyncJob.findMany({
    where: {
      line: input.line,
      system: input.system,
      status: input.status
    },
    orderBy: { createdAt: "desc" },
    take: input.limit
  });
}

export interface ReconciliationInput {
  line: string;
  system?: string;
  windowMinutes: number;
}

export async function getIntegrationReconciliation(input: ReconciliationInput) {
  const windowStart = new Date(Date.now() - input.windowMinutes * 60_000);

  const [counts, failedJobs] = await Promise.all([
    prisma.integrationSyncJob.groupBy({
      by: ["status"],
      where: {
        line: input.line,
        system: input.system,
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
        line: input.line,
        system: input.system,
        status: IntegrationSyncStatus.failed,
        createdAt: {
          gte: windowStart
        }
      },
      orderBy: { updatedAt: "desc" },
      take: 25
    })
  ]);

  const summary: Record<IntegrationSyncStatus, number> = {
    queued: 0,
    processing: 0,
    completed: 0,
    failed: 0
  };

  for (const row of counts) {
    summary[row.status] = row._count._all;
  }

  return {
    line: input.line,
    system: input.system ?? null,
    windowMinutes: input.windowMinutes,
    summary,
    failedJobs
  };
}

export interface RetryIntegrationSyncInput {
  actorUserId: string;
  jobId: string;
  assertLineAccess?: (line: string) => void;
}

export async function retryIntegrationSync(input: RetryIntegrationSyncInput) {
  const existing = await prisma.integrationSyncJob.findUnique({
    where: { id: input.jobId }
  });

  if (!existing) {
    throw new AppError(404, "INTEGRATION_SYNC_JOB_NOT_FOUND", `Integration sync job ${input.jobId} not found`);
  }

  input.assertLineAccess?.(existing.line);

  return prisma.$transaction(async (tx) => {
    const next = await tx.integrationSyncJob.update({
      where: { id: existing.id },
      data: {
        status: IntegrationSyncStatus.queued,
        attemptCount: {
          increment: 1
        },
        nextRetryAt: null,
        lastError: null,
        triggeredByUserId: input.actorUserId
      }
    });

    await createAuditEvent(tx, {
      actorUserId: input.actorUserId,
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
}
