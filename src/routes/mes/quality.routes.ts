import {
  NonconformanceStatus,
  ProductionEventType,
  WorkOrderStatus
} from "@prisma/client";
import { Router } from "express";
import { assertLineScope, requireAuthContext } from "../../auth/permissions.js";
import { AppError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { requirePermission } from "../../middleware/rbac.js";
import { createAuditEvent } from "../../services/audit-service.js";
import {
  assertMachineMatchesLine,
  canTransitionStatus,
  downtimeCloseBodySchema,
  downtimeCloseParamsSchema,
  downtimeCreateBodySchema,
  nonconformanceCreateBodySchema,
  nonconformanceListQuerySchema,
  nonconformanceParamsSchema,
  nonconformanceStatusBodySchema,
  oeeQuerySchema,
  qualityCheckCreateBodySchema,
  qualityCheckListQuerySchema,
  validNonconformanceTransitions
} from "../mes.js";

export const qualityRoutes = Router();
const mesRouter = qualityRoutes;

mesRouter.post("/mes/downtime-events", requirePermission("mes:execute"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = downtimeCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    if (body.machineId) {
      await assertMachineMatchesLine(body.machineId, body.line);
    }

    if (body.workOrderId) {
      const workOrder = await prisma.workOrder.findUnique({
        where: { id: body.workOrderId },
        select: {
          id: true,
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

    const startedAt = body.startedAt ?? new Date();
    const endedAt = body.endedAt;
    if (endedAt && endedAt < startedAt) {
      throw new AppError(422, "INVALID_DOWNTIME_WINDOW", "endedAt must be greater than or equal to startedAt");
    }

    const created = await prisma.$transaction(async (tx) => {
      const downtime = await tx.downtimeEvent.create({
        data: {
          line: body.line,
          machineId: body.machineId,
          workOrderId: body.workOrderId,
          reasonCode: body.reasonCode.trim(),
          comment: body.comment?.trim(),
          startedAt,
          endedAt,
          createdByUserId: auth.user.id
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "mes.downtime_created",
        entityType: "downtime_event",
        entityId: downtime.id,
        metadata: {
          line: downtime.line,
          machineId: downtime.machineId,
          workOrderId: downtime.workOrderId,
          reasonCode: downtime.reasonCode
        }
      });

      return downtime;
    });

    res.status(201).json({
      eventId: created.id,
      line: created.line,
      machineId: created.machineId,
      workOrderId: created.workOrderId,
      reasonCode: created.reasonCode,
      comment: created.comment,
      startedAt: created.startedAt,
      endedAt: created.endedAt,
      createdByUserId: created.createdByUserId,
      createdAt: created.createdAt,
      updatedAt: created.updatedAt
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.patch("/mes/downtime-events/:eventId/close", requirePermission("mes:execute"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { eventId } = downtimeCloseParamsSchema.parse(req.params);
    const body = downtimeCloseBodySchema.parse(req.body);

    const event = await prisma.downtimeEvent.findUnique({
      where: { id: eventId }
    });

    if (!event) {
      throw new AppError(404, "DOWNTIME_EVENT_NOT_FOUND", `Downtime event ${eventId} not found`);
    }

    assertLineScope(req, event.line);

    const endedAt = body.endedAt ?? new Date();
    if (endedAt < event.startedAt) {
      throw new AppError(422, "INVALID_DOWNTIME_WINDOW", "endedAt must be greater than or equal to startedAt");
    }

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.downtimeEvent.update({
        where: { id: event.id },
        data: {
          endedAt,
          comment: body.comment === undefined ? event.comment : body.comment.trim()
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "mes.downtime_closed",
        entityType: "downtime_event",
        entityId: next.id,
        metadata: {
          line: next.line,
          endedAt: next.endedAt
        }
      });

      return next;
    });

    res.status(200).json({
      eventId: updated.id,
      line: updated.line,
      machineId: updated.machineId,
      workOrderId: updated.workOrderId,
      reasonCode: updated.reasonCode,
      comment: updated.comment,
      startedAt: updated.startedAt,
      endedAt: updated.endedAt,
      createdByUserId: updated.createdByUserId,
      createdAt: updated.createdAt,
      updatedAt: updated.updatedAt
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/oee/summary", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = oeeQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    if (query.machineId) {
      await assertMachineMatchesLine(query.machineId, query.line);
    }

    const now = new Date();
    const windowStart = new Date(now.getTime() - query.windowMinutes * 60_000);

    const [productionTotals, downtimeEvents, targetAggregate] = await Promise.all([
      prisma.productionEvent.groupBy({
        by: ["type"],
        where: {
          line: query.line,
          machineId: query.machineId,
          occurredAt: {
            gte: windowStart
          },
          type: {
            in: [ProductionEventType.good_count, ProductionEventType.scrap_count]
          }
        },
        _sum: {
          quantity: true
        }
      }),
      prisma.downtimeEvent.findMany({
        where: {
          line: query.line,
          machineId: query.machineId,
          startedAt: {
            lt: now
          },
          OR: [
            { endedAt: null },
            {
              endedAt: {
                gt: windowStart
              }
            }
          ]
        },
        select: {
          startedAt: true,
          endedAt: true,
          reasonCode: true
        }
      }),
      prisma.workOrder.aggregate({
        _sum: {
          targetQuantity: true
        },
        where: {
          line: query.line,
          machineId: query.machineId,
          OR: [
            { status: WorkOrderStatus.in_progress },
            { startedAt: { gte: windowStart } },
            { completedAt: { gte: windowStart } }
          ]
        }
      })
    ]);

    let goodCount = 0;
    let scrapCount = 0;
    for (const item of productionTotals) {
      if (item.type === ProductionEventType.good_count) {
        goodCount += item._sum.quantity ?? 0;
      } else if (item.type === ProductionEventType.scrap_count) {
        scrapCount += item._sum.quantity ?? 0;
      }
    }

    let downtimeMinutes = 0;
    for (const event of downtimeEvents) {
      const startMs = Math.max(event.startedAt.getTime(), windowStart.getTime());
      const endMs = Math.min((event.endedAt ?? now).getTime(), now.getTime());
      if (endMs > startMs) {
        downtimeMinutes += (endMs - startMs) / 60_000;
      }
    }

    const totalCount = goodCount + scrapCount;
    const totalTarget = targetAggregate._sum.targetQuantity ?? 0;

    const availability = Math.max(0, Math.min(1, (query.windowMinutes - downtimeMinutes) / query.windowMinutes));
    const performance = totalTarget > 0 ? Math.max(0, Math.min(1, totalCount / totalTarget)) : (totalCount > 0 ? 1 : 0);
    const quality = totalCount > 0 ? goodCount / totalCount : 1;
    const oee = availability * performance * quality;

    res.status(200).json({
      line: query.line,
      machineId: query.machineId ?? null,
      windowMinutes: query.windowMinutes,
      capturedAt: now,
      counts: {
        good: goodCount,
        scrap: scrapCount,
        total: totalCount,
        target: totalTarget
      },
      downtime: {
        minutes: Number(downtimeMinutes.toFixed(2)),
        events: downtimeEvents.length
      },
      factors: {
        availability: Number(availability.toFixed(4)),
        performance: Number(performance.toFixed(4)),
        quality: Number(quality.toFixed(4))
      },
      percentages: {
        availability: Number((availability * 100).toFixed(2)),
        performance: Number((performance * 100).toFixed(2)),
        quality: Number((quality * 100).toFixed(2)),
        oee: Number((oee * 100).toFixed(2))
      }
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.post("/mes/quality-checks", requirePermission("mes:execute"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = qualityCheckCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    if (body.machineId) {
      await assertMachineMatchesLine(body.machineId, body.line);
    }

    if (body.workOrderId) {
      const workOrder = await prisma.workOrder.findUnique({
        where: { id: body.workOrderId },
        select: {
          id: true,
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
      const qualityCheck = await tx.qualityCheck.create({
        data: {
          line: body.line,
          machineId: body.machineId,
          workOrderId: body.workOrderId,
          checkpoint: body.checkpoint.trim(),
          result: body.result,
          measuredValue: body.measuredValue,
          measuredUnit: body.measuredUnit?.trim(),
          note: body.note?.trim(),
          createdByUserId: auth.user.id
        },
        include: {
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          }
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "mes.quality_check_logged",
        entityType: "quality_check",
        entityId: qualityCheck.id,
        metadata: {
          line: qualityCheck.line,
          machineId: qualityCheck.machineId,
          result: qualityCheck.result
        }
      });

      return qualityCheck;
    });

    res.status(201).json({
      checkId: created.id,
      line: created.line,
      machineId: created.machineId,
      workOrderId: created.workOrderId,
      checkpoint: created.checkpoint,
      result: created.result,
      measuredValue: created.measuredValue,
      measuredUnit: created.measuredUnit,
      note: created.note,
      checkedAt: created.checkedAt,
      createdAt: created.createdAt,
      createdBy: created.createdBy
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/quality-checks", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = qualityCheckListQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    if (query.machineId) {
      await assertMachineMatchesLine(query.machineId, query.line);
    }

    const items = await prisma.qualityCheck.findMany({
      where: {
        line: query.line,
        machineId: query.machineId,
        workOrderId: query.workOrderId,
        result: query.result
      },
      orderBy: { checkedAt: "desc" },
      take: query.limit,
      include: {
        createdBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        }
      }
    });

    res.status(200).json({
      items: items.map((item) => ({
        checkId: item.id,
        line: item.line,
        machineId: item.machineId,
        workOrderId: item.workOrderId,
        checkpoint: item.checkpoint,
        result: item.result,
        measuredValue: item.measuredValue,
        measuredUnit: item.measuredUnit,
        note: item.note,
        checkedAt: item.checkedAt,
        createdAt: item.createdAt,
        createdBy: item.createdBy
      }))
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.post("/mes/nonconformances", requirePermission("mes:execute"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = nonconformanceCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    if (body.machineId) {
      await assertMachineMatchesLine(body.machineId, body.line);
    }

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

    if (body.lotId) {
      const lot = await prisma.materialLot.findUnique({
        where: { id: body.lotId },
        select: {
          line: true
        }
      });
      if (!lot) {
        throw new AppError(404, "LOT_NOT_FOUND", `Material lot ${body.lotId} not found`);
      }
      if (lot.line !== body.line) {
        throw new AppError(409, "LOT_LINE_MISMATCH", `Lot ${body.lotId} is assigned to ${lot.line}, not ${body.line}`);
      }
    }

    const created = await prisma.$transaction(async (tx) => {
      const nonconformance = await tx.nonconformance.create({
        data: {
          line: body.line,
          machineId: body.machineId,
          workOrderId: body.workOrderId,
          lotId: body.lotId,
          category: body.category.trim(),
          severity: body.severity.trim(),
          description: body.description.trim(),
          createdByUserId: auth.user.id
        },
        include: {
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          resolvedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          }
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "mes.nonconformance_created",
        entityType: "nonconformance",
        entityId: nonconformance.id,
        metadata: {
          line: nonconformance.line,
          machineId: nonconformance.machineId,
          workOrderId: nonconformance.workOrderId,
          lotId: nonconformance.lotId,
          severity: nonconformance.severity
        }
      });

      return nonconformance;
    });

    res.status(201).json({
      nonconformanceId: created.id,
      line: created.line,
      machineId: created.machineId,
      workOrderId: created.workOrderId,
      lotId: created.lotId,
      category: created.category,
      severity: created.severity,
      status: created.status,
      description: created.description,
      disposition: created.disposition,
      resolvedAt: created.resolvedAt,
      createdAt: created.createdAt,
      updatedAt: created.updatedAt,
      createdBy: created.createdBy,
      resolvedBy: created.resolvedBy
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/nonconformances", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = nonconformanceListQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    if (query.machineId) {
      await assertMachineMatchesLine(query.machineId, query.line);
    }

    const items = await prisma.nonconformance.findMany({
      where: {
        line: query.line,
        status: query.status,
        machineId: query.machineId,
        workOrderId: query.workOrderId,
        lotId: query.lotId
      },
      orderBy: { createdAt: "desc" },
      take: query.limit,
      include: {
        createdBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        resolvedBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        }
      }
    });

    res.status(200).json({
      items: items.map((item) => ({
        nonconformanceId: item.id,
        line: item.line,
        machineId: item.machineId,
        workOrderId: item.workOrderId,
        lotId: item.lotId,
        category: item.category,
        severity: item.severity,
        status: item.status,
        description: item.description,
        disposition: item.disposition,
        resolvedAt: item.resolvedAt,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
        createdBy: item.createdBy,
        resolvedBy: item.resolvedBy
      }))
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.patch("/mes/nonconformances/:nonconformanceId/status", requirePermission("mes:manage"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { nonconformanceId } = nonconformanceParamsSchema.parse(req.params);
    const body = nonconformanceStatusBodySchema.parse(req.body);

    const existing = await prisma.nonconformance.findUnique({
      where: { id: nonconformanceId }
    });

    if (!existing) {
      throw new AppError(404, "NONCONFORMANCE_NOT_FOUND", `Nonconformance ${nonconformanceId} not found`);
    }

    assertLineScope(req, existing.line);

    if (!canTransitionStatus(existing.status, body.status, validNonconformanceTransitions)) {
      throw new AppError(409, "INVALID_NONCONFORMANCE_STATUS_TRANSITION", `Cannot transition ${existing.status} -> ${body.status}`);
    }

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.nonconformance.update({
        where: { id: existing.id },
        data: {
          status: body.status,
          disposition: body.disposition === undefined ? existing.disposition : body.disposition?.trim(),
          resolvedAt:
            body.status === NonconformanceStatus.resolved || body.status === NonconformanceStatus.closed
              ? new Date()
              : existing.resolvedAt,
          resolvedByUserId:
            body.status === NonconformanceStatus.resolved || body.status === NonconformanceStatus.closed
              ? auth.user.id
              : existing.resolvedByUserId
        },
        include: {
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          resolvedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          }
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "mes.nonconformance_status_updated",
        entityType: "nonconformance",
        entityId: next.id,
        metadata: {
          fromStatus: existing.status,
          toStatus: next.status,
          disposition: next.disposition
        }
      });

      return next;
    });

    res.status(200).json({
      nonconformanceId: updated.id,
      line: updated.line,
      machineId: updated.machineId,
      workOrderId: updated.workOrderId,
      lotId: updated.lotId,
      category: updated.category,
      severity: updated.severity,
      status: updated.status,
      description: updated.description,
      disposition: updated.disposition,
      resolvedAt: updated.resolvedAt,
      createdAt: updated.createdAt,
      updatedAt: updated.updatedAt,
      createdBy: updated.createdBy,
      resolvedBy: updated.resolvedBy
    });
  } catch (error) {
    next(error);
  }
});
