import {
  NonconformanceStatus,
  Prisma,
  ProductionEventType,
  QualityCheckResult,
  WorkOrderStatus
} from "@prisma/client";
import { AppError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { createAuditEvent } from "../audit-service.js";

export interface CreateDowntimeEventInput {
  actorUserId: string;
  line: string;
  machineId?: string;
  workOrderId?: string;
  reasonCode: string;
  comment?: string;
  startedAt?: Date;
  endedAt?: Date;
}

export async function createDowntimeEvent(input: CreateDowntimeEventInput) {
  if (input.workOrderId) {
    const workOrder = await prisma.workOrder.findUnique({
      where: { id: input.workOrderId },
      select: {
        id: true,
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

  const startedAt = input.startedAt ?? new Date();
  const endedAt = input.endedAt;
  if (endedAt && endedAt < startedAt) {
    throw new AppError(422, "INVALID_DOWNTIME_WINDOW", "endedAt must be greater than or equal to startedAt");
  }

  return prisma.$transaction(async (tx) => {
    const downtime = await tx.downtimeEvent.create({
      data: {
        line: input.line,
        machineId: input.machineId,
        workOrderId: input.workOrderId,
        reasonCode: input.reasonCode.trim(),
        comment: input.comment?.trim(),
        startedAt,
        endedAt,
        createdByUserId: input.actorUserId
      }
    });

    await createAuditEvent(tx, {
      actorUserId: input.actorUserId,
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
}

export interface CloseDowntimeEventInput {
  actorUserId: string;
  eventId: string;
  endedAt?: Date;
  comment?: string;
  assertLineAccess?: (line: string) => void;
}

export async function closeDowntimeEvent(input: CloseDowntimeEventInput) {
  const event = await prisma.downtimeEvent.findUnique({
    where: { id: input.eventId }
  });

  if (!event) {
    throw new AppError(404, "DOWNTIME_EVENT_NOT_FOUND", `Downtime event ${input.eventId} not found`);
  }
  input.assertLineAccess?.(event.line);

  const endedAt = input.endedAt ?? new Date();
  if (endedAt < event.startedAt) {
    throw new AppError(422, "INVALID_DOWNTIME_WINDOW", "endedAt must be greater than or equal to startedAt");
  }

  const updated = await prisma.$transaction(async (tx) => {
    const next = await tx.downtimeEvent.update({
      where: { id: event.id },
      data: {
        endedAt,
        comment: input.comment === undefined ? event.comment : input.comment.trim()
      }
    });

    await createAuditEvent(tx, {
      actorUserId: input.actorUserId,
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

  return {
    event,
    updated
  };
}

export interface OeeSummaryInput {
  line: string;
  machineId?: string;
  windowMinutes: number;
}

export async function getOeeSummary(input: OeeSummaryInput) {
  const now = new Date();
  const windowStart = new Date(now.getTime() - input.windowMinutes * 60_000);

  const [productionTotals, downtimeEvents, targetAggregate] = await Promise.all([
    prisma.productionEvent.groupBy({
      by: ["type"],
      where: {
        line: input.line,
        machineId: input.machineId,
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
        line: input.line,
        machineId: input.machineId,
        startedAt: {
          lt: now
        },
        OR: [{ endedAt: null }, { endedAt: { gt: windowStart } }]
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
        line: input.line,
        machineId: input.machineId,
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

  const availability = Math.max(0, Math.min(1, (input.windowMinutes - downtimeMinutes) / input.windowMinutes));
  const performance = totalTarget > 0 ? Math.max(0, Math.min(1, totalCount / totalTarget)) : (totalCount > 0 ? 1 : 0);
  const quality = totalCount > 0 ? goodCount / totalCount : 1;
  const oee = availability * performance * quality;

  return {
    line: input.line,
    machineId: input.machineId ?? null,
    windowMinutes: input.windowMinutes,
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
  };
}

export interface CreateQualityCheckInput {
  actorUserId: string;
  line: string;
  machineId?: string;
  workOrderId?: string;
  checkpoint: string;
  result: QualityCheckResult;
  measuredValue?: number;
  measuredUnit?: string;
  note?: string;
}

export async function createQualityCheck(input: CreateQualityCheckInput) {
  if (input.workOrderId) {
    const workOrder = await prisma.workOrder.findUnique({
      where: { id: input.workOrderId },
      select: {
        id: true,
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
    const qualityCheck = await tx.qualityCheck.create({
      data: {
        line: input.line,
        machineId: input.machineId,
        workOrderId: input.workOrderId,
        checkpoint: input.checkpoint.trim(),
        result: input.result,
        measuredValue: input.measuredValue,
        measuredUnit: input.measuredUnit?.trim(),
        note: input.note?.trim(),
        createdByUserId: input.actorUserId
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
      actorUserId: input.actorUserId,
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
}

export interface ListQualityChecksInput {
  line: string;
  machineId?: string;
  workOrderId?: string;
  result?: QualityCheckResult;
  limit: number;
}

export function listQualityChecks(input: ListQualityChecksInput) {
  return prisma.qualityCheck.findMany({
    where: {
      line: input.line,
      machineId: input.machineId,
      workOrderId: input.workOrderId,
      result: input.result
    },
    orderBy: { checkedAt: "desc" },
    take: input.limit,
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
}

export interface CreateNonconformanceInput {
  actorUserId: string;
  line: string;
  machineId?: string;
  workOrderId?: string;
  lotId?: string;
  category: string;
  severity: string;
  description: string;
}

export async function createNonconformance(input: CreateNonconformanceInput) {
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

  if (input.lotId) {
    const lot = await prisma.materialLot.findUnique({
      where: { id: input.lotId },
      select: {
        line: true
      }
    });
    if (!lot) {
      throw new AppError(404, "LOT_NOT_FOUND", `Material lot ${input.lotId} not found`);
    }
    if (lot.line !== input.line) {
      throw new AppError(409, "LOT_LINE_MISMATCH", `Lot ${input.lotId} is assigned to ${lot.line}, not ${input.line}`);
    }
  }

  return prisma.$transaction(async (tx) => {
    const nonconformance = await tx.nonconformance.create({
      data: {
        line: input.line,
        machineId: input.machineId,
        workOrderId: input.workOrderId,
        lotId: input.lotId,
        category: input.category.trim(),
        severity: input.severity.trim(),
        description: input.description.trim(),
        createdByUserId: input.actorUserId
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
      actorUserId: input.actorUserId,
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
}

export interface ListNonconformancesInput {
  line: string;
  status?: NonconformanceStatus;
  machineId?: string;
  workOrderId?: string;
  lotId?: string;
  limit: number;
}

export function listNonconformances(input: ListNonconformancesInput) {
  return prisma.nonconformance.findMany({
    where: {
      line: input.line,
      status: input.status,
      machineId: input.machineId,
      workOrderId: input.workOrderId,
      lotId: input.lotId
    },
    orderBy: { createdAt: "desc" },
    take: input.limit,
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
}

const validNonconformanceTransitions: Record<NonconformanceStatus, NonconformanceStatus[]> = {
  open: ["contained", "resolved", "closed"],
  contained: ["resolved", "closed"],
  resolved: ["closed"],
  closed: []
};

function canTransitionStatus<T extends string>(from: T, to: T, transitions: Record<T, T[]>): boolean {
  if (from === to) {
    return true;
  }
  return transitions[from].includes(to);
}

export interface UpdateNonconformanceStatusInput {
  actorUserId: string;
  nonconformanceId: string;
  status: NonconformanceStatus;
  disposition?: string;
  assertLineAccess?: (line: string) => void;
}

export async function updateNonconformanceStatus(input: UpdateNonconformanceStatusInput) {
  const existing = await prisma.nonconformance.findUnique({
    where: { id: input.nonconformanceId }
  });

  if (!existing) {
    throw new AppError(404, "NONCONFORMANCE_NOT_FOUND", `Nonconformance ${input.nonconformanceId} not found`);
  }
  input.assertLineAccess?.(existing.line);

  if (!canTransitionStatus(existing.status, input.status, validNonconformanceTransitions)) {
    throw new AppError(409, "INVALID_NONCONFORMANCE_STATUS_TRANSITION", `Cannot transition ${existing.status} -> ${input.status}`);
  }

  const updated = await prisma.$transaction(async (tx) => {
    const next = await tx.nonconformance.update({
      where: { id: existing.id },
      data: {
        status: input.status,
        disposition: input.disposition === undefined ? existing.disposition : input.disposition?.trim(),
        resolvedAt:
          input.status === NonconformanceStatus.resolved || input.status === NonconformanceStatus.closed
            ? new Date()
            : existing.resolvedAt,
        resolvedByUserId:
          input.status === NonconformanceStatus.resolved || input.status === NonconformanceStatus.closed
            ? input.actorUserId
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
      actorUserId: input.actorUserId,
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

  return {
    existing,
    updated
  };
}
