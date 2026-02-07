import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { requirePermission } from "../middleware/rbac.js";
import { assertLineScope } from "../auth/permissions.js";
import { AppError } from "../lib/errors.js";
import { decodeCursorToken, encodeCursorToken } from "../lib/cursor.js";

export const querySchema = z.object({
  entityType: z.string().min(1),
  entityId: z.string().min(1),
  action: z.string().optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(50)
});

export const auditCursorSchema = z.object({
  occurredAt: z.string().datetime(),
  id: z.string().min(1)
});

export const auditRouter = Router();

async function resolveLineForEntity(entityType: string, entityId: string): Promise<string> {
  if (entityType === "work_instruction") {
    const instruction = await prisma.workInstruction.findUnique({
      where: { id: entityId },
      include: { machine: true }
    });

    if (!instruction) {
      throw new AppError(404, "ENTITY_NOT_FOUND", `Work instruction ${entityId} not found`);
    }

    return instruction.machine.line;
  }

  if (entityType === "skill") {
    const skill = await prisma.skill.findUnique({
      where: { id: entityId },
      select: { line: true }
    });

    if (!skill) {
      throw new AppError(404, "ENTITY_NOT_FOUND", `Skill ${entityId} not found`);
    }

    return skill.line;
  }

  if (entityType === "skill_assignment") {
    const assignment = await prisma.skillAssignment.findUnique({
      where: { id: entityId },
      select: { line: true }
    });

    if (!assignment) {
      throw new AppError(404, "ENTITY_NOT_FOUND", `Skill assignment ${entityId} not found`);
    }

    return assignment.line;
  }

  if (entityType === "work_order") {
    const workOrder = await prisma.workOrder.findUnique({
      where: { id: entityId },
      select: { line: true }
    });

    if (!workOrder) {
      throw new AppError(404, "ENTITY_NOT_FOUND", `Work order ${entityId} not found`);
    }

    return workOrder.line;
  }

  if (entityType === "work_order_operation") {
    const operation = await prisma.workOrderOperation.findUnique({
      where: { id: entityId },
      select: {
        workOrder: {
          select: {
            line: true
          }
        }
      }
    });

    if (!operation) {
      throw new AppError(404, "ENTITY_NOT_FOUND", `Work order operation ${entityId} not found`);
    }

    return operation.workOrder.line;
  }

  if (entityType === "downtime_event") {
    const event = await prisma.downtimeEvent.findUnique({
      where: { id: entityId },
      select: { line: true }
    });

    if (!event) {
      throw new AppError(404, "ENTITY_NOT_FOUND", `Downtime event ${entityId} not found`);
    }

    return event.line;
  }

  if (entityType === "quality_check") {
    const qualityCheck = await prisma.qualityCheck.findUnique({
      where: { id: entityId },
      select: { line: true }
    });

    if (!qualityCheck) {
      throw new AppError(404, "ENTITY_NOT_FOUND", `Quality check ${entityId} not found`);
    }

    return qualityCheck.line;
  }

  if (entityType === "nonconformance") {
    const nonconformance = await prisma.nonconformance.findUnique({
      where: { id: entityId },
      select: { line: true }
    });

    if (!nonconformance) {
      throw new AppError(404, "ENTITY_NOT_FOUND", `Nonconformance ${entityId} not found`);
    }

    return nonconformance.line;
  }

  if (entityType === "mes_exception") {
    const mesException = await prisma.mesException.findUnique({
      where: { id: entityId },
      select: { line: true }
    });

    if (!mesException) {
      throw new AppError(404, "ENTITY_NOT_FOUND", `MES exception ${entityId} not found`);
    }

    return mesException.line;
  }

  if (entityType === "exception_escalation_policy") {
    const policy = await prisma.exceptionEscalationPolicy.findUnique({
      where: { id: entityId },
      select: { line: true }
    });

    if (!policy) {
      throw new AppError(404, "ENTITY_NOT_FOUND", `Exception escalation policy ${entityId} not found`);
    }

    return policy.line;
  }

  if (entityType === "exception_escalation_event") {
    const event = await prisma.exceptionEscalationEvent.findUnique({
      where: { id: entityId },
      select: { line: true }
    });

    if (!event) {
      throw new AppError(404, "ENTITY_NOT_FOUND", `Exception escalation event ${entityId} not found`);
    }

    return event.line;
  }

  if (entityType === "shift_handover") {
    const handover = await prisma.shiftHandover.findUnique({
      where: { id: entityId },
      select: { line: true }
    });

    if (!handover) {
      throw new AppError(404, "ENTITY_NOT_FOUND", `Shift handover ${entityId} not found`);
    }

    return handover.line;
  }

  if (entityType === "shift_handover_entry") {
    const entry = await prisma.shiftHandoverEntry.findUnique({
      where: { id: entityId },
      select: { line: true }
    });

    if (!entry) {
      throw new AppError(404, "ENTITY_NOT_FOUND", `Shift handover entry ${entityId} not found`);
    }

    return entry.line;
  }

  if (entityType === "changeover_standard") {
    const standard = await prisma.changeoverStandard.findUnique({
      where: { id: entityId },
      select: { line: true }
    });

    if (!standard) {
      throw new AppError(404, "ENTITY_NOT_FOUND", `Changeover standard ${entityId} not found`);
    }

    return standard.line;
  }

  if (entityType === "changeover_run") {
    const run = await prisma.changeoverRun.findUnique({
      where: { id: entityId },
      select: { line: true }
    });

    if (!run) {
      throw new AppError(404, "ENTITY_NOT_FOUND", `Changeover run ${entityId} not found`);
    }

    return run.line;
  }

  if (entityType === "maintenance_window") {
    const window = await prisma.maintenanceWindow.findUnique({
      where: { id: entityId },
      select: { line: true }
    });

    if (!window) {
      throw new AppError(404, "ENTITY_NOT_FOUND", `Maintenance window ${entityId} not found`);
    }

    return window.line;
  }

  if (entityType === "pm_task") {
    const pmTask = await prisma.pmTask.findUnique({
      where: { id: entityId },
      select: { line: true }
    });

    if (!pmTask) {
      throw new AppError(404, "ENTITY_NOT_FOUND", `PM task ${entityId} not found`);
    }

    return pmTask.line;
  }

  if (entityType === "material_lot") {
    const lot = await prisma.materialLot.findUnique({
      where: { id: entityId },
      select: { line: true }
    });

    if (!lot) {
      throw new AppError(404, "ENTITY_NOT_FOUND", `Material lot ${entityId} not found`);
    }

    return lot.line;
  }

  if (entityType === "integration_sync_job") {
    const job = await prisma.integrationSyncJob.findUnique({
      where: { id: entityId },
      select: { line: true }
    });

    if (!job) {
      throw new AppError(404, "ENTITY_NOT_FOUND", `Integration sync job ${entityId} not found`);
    }

    return job.line;
  }

  throw new AppError(400, "UNSUPPORTED_ENTITY_TYPE", `Audit lookup for entity type ${entityType} is not supported`);
}

auditRouter.get("/audit-events", requirePermission("audit:read"), async (req, res, next) => {
  try {
    const query = querySchema.parse(req.query);
    const line = await resolveLineForEntity(query.entityType, query.entityId);
    assertLineScope(req, line);

    const cursor = query.cursor
      ? decodeCursorToken(query.cursor, auditCursorSchema)
      : null;

    const take = query.limit + 1;
    const cursorOccurredAt = cursor ? new Date(cursor.occurredAt) : null;

    const items = await prisma.auditEvent.findMany({
      where: {
        AND: [
          {
            entityType: query.entityType,
            entityId: query.entityId,
            action: query.action,
            occurredAt: {
              gte: query.from ? new Date(query.from) : undefined,
              lte: query.to ? new Date(query.to) : undefined
            }
          },
          cursor
            ? {
              OR: [
                {
                  occurredAt: {
                    lt: cursorOccurredAt ?? undefined
                  }
                },
                {
                  occurredAt: cursorOccurredAt ?? undefined,
                  id: {
                    lt: cursor.id
                  }
                }
              ]
            }
            : {}
        ]
      },
      orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
      take
    });

    const hasMore = items.length > query.limit;
    const sliced = hasMore ? items.slice(0, query.limit) : items;
    const last = sliced[sliced.length - 1];
    const nextCursor = hasMore && last
      ? encodeCursorToken({
        occurredAt: last.occurredAt.toISOString(),
        id: last.id
      })
      : null;

    res.json({
      items: sliced,
      page: {
        hasMore,
        nextCursor
      }
    });
  } catch (error) {
    next(error);
  }
});
