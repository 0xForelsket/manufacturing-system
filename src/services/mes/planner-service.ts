import {
  MaintenanceWindowStatus,
  MesExceptionStatus,
  PmTaskStatus,
  Prisma,
  WorkOrderStatus
} from "@prisma/client";
import { AppError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import {
  buildMaintenanceOverlapMap,
  buildPmLockoutMap,
  buildScheduleConflictMap,
  deriveScheduledEndAt,
  isLatePlannedWorkOrder
} from "../../routes/mes/schemas.js";
import { createAuditEvent } from "../audit-service.js";
import { mesPlannerTemplateInclude, workOrderBaseInclude } from "../includes.js";

type PlannerWorkOrder = Prisma.WorkOrderGetPayload<{
  include: typeof workOrderBaseInclude;
}>;

type PlannerTemplate = Prisma.MesPlannerTemplateGetPayload<{
  include: typeof mesPlannerTemplateInclude;
}>;

export interface DispatchBoardInput {
  line: string;
  includeCompleted: boolean;
  limit: number;
}

export interface DispatchBoardItem {
  workOrder: PlannerWorkOrder;
  isLate: boolean;
  conflictWorkOrderIds: string[];
  maintenanceWindowIds: string[];
  pmLockoutTaskIds: string[];
  isPlanningLocked: boolean;
}

export interface DispatchBoardSummary {
  planned: number;
  inProgress: number;
  completed: number;
  cancelled: number;
  latePlanned: number;
  conflicted: number;
  openExceptions: number;
  maintenanceWindows: number;
  pmLockouts: number;
  planningBlocked: number;
  totalTarget: number;
  totalProduced: number;
}

export interface DispatchBoardResult {
  line: string;
  summary: DispatchBoardSummary;
  items: DispatchBoardItem[];
}

export async function getDispatchBoard(input: DispatchBoardInput): Promise<DispatchBoardResult> {
  const workOrders = await prisma.workOrder.findMany({
    where: {
      line: input.line,
      status: input.includeCompleted
        ? undefined
        : { notIn: [WorkOrderStatus.completed, WorkOrderStatus.cancelled] }
    },
    orderBy: [
      { status: "asc" },
      { priority: "desc" },
      { dueAt: "asc" },
      { scheduledStartAt: "asc" },
      { createdAt: "desc" }
    ],
    take: input.limit,
    include: workOrderBaseInclude
  });

  const conflictMap = buildScheduleConflictMap(workOrders);
  const now = new Date();

  const [openExceptions, maintenanceWindows, pmLockoutTasks] = await Promise.all([
    prisma.mesException.count({
      where: {
        line: input.line,
        status: {
          in: [MesExceptionStatus.open, MesExceptionStatus.acknowledged]
        }
      }
    }),
    prisma.maintenanceWindow.findMany({
      where: {
        line: input.line,
        status: MaintenanceWindowStatus.scheduled,
        endsAt: {
          gt: now
        }
      },
      select: {
        id: true,
        machineId: true,
        startsAt: true,
        endsAt: true
      }
    }),
    prisma.pmTask.findMany({
      where: {
        line: input.line,
        lockPlanning: true,
        status: {
          in: [PmTaskStatus.open, PmTaskStatus.in_progress]
        }
      },
      select: {
        id: true,
        machineId: true
      }
    })
  ]);

  const maintenanceMap = buildMaintenanceOverlapMap(workOrders, maintenanceWindows);
  const pmLockoutMap = buildPmLockoutMap(workOrders, pmLockoutTasks);

  const summary = workOrders.reduce<DispatchBoardSummary>(
    (acc, item) => {
      if (item.status === WorkOrderStatus.planned) {
        acc.planned += 1;
      } else if (item.status === WorkOrderStatus.in_progress) {
        acc.inProgress += 1;
      } else if (item.status === WorkOrderStatus.completed) {
        acc.completed += 1;
      } else if (item.status === WorkOrderStatus.cancelled) {
        acc.cancelled += 1;
      }

      if (isLatePlannedWorkOrder(item)) {
        acc.latePlanned += 1;
      }

      const maintenanceWindowIds = maintenanceMap.get(item.id) ?? [];
      const pmLockoutTaskIds = pmLockoutMap.get(item.id) ?? [];
      if (maintenanceWindowIds.length > 0 || pmLockoutTaskIds.length > 0) {
        acc.planningBlocked += 1;
      }

      acc.totalTarget += item.targetQuantity;
      acc.totalProduced += item.producedQuantity;
      return acc;
    },
    {
      planned: 0,
      inProgress: 0,
      completed: 0,
      cancelled: 0,
      latePlanned: 0,
      conflicted: conflictMap.size,
      openExceptions,
      maintenanceWindows: maintenanceWindows.length,
      pmLockouts: pmLockoutTasks.length,
      planningBlocked: 0,
      totalTarget: 0,
      totalProduced: 0
    }
  );

  const items = workOrders.map((item) => {
    const conflictWorkOrderIds = conflictMap.get(item.id) ?? [];
    const maintenanceWindowIds = maintenanceMap.get(item.id) ?? [];
    const pmLockoutTaskIds = pmLockoutMap.get(item.id) ?? [];

    return {
      workOrder: item,
      isLate: isLatePlannedWorkOrder(item),
      conflictWorkOrderIds,
      maintenanceWindowIds,
      pmLockoutTaskIds,
      isPlanningLocked: maintenanceWindowIds.length > 0 || pmLockoutTaskIds.length > 0
    };
  });

  return {
    line: input.line,
    summary,
    items
  };
}

export interface ListPlannerTemplatesInput {
  line: string;
  limit: number;
}

export function listPlannerTemplates(input: ListPlannerTemplatesInput) {
  return prisma.mesPlannerTemplate.findMany({
    where: {
      line: input.line
    },
    orderBy: [{ name: "asc" }],
    take: input.limit,
    include: mesPlannerTemplateInclude
  });
}

export interface CreatePlannerTemplateInput {
  actorUserId: string;
  line: string;
  name: string;
  description?: string;
  scheduleDefaults: Prisma.InputJsonValue;
}

export function createPlannerTemplate(input: CreatePlannerTemplateInput): Promise<PlannerTemplate> {
  return prisma.$transaction(async (tx) => {
    const template = await tx.mesPlannerTemplate.create({
      data: {
        line: input.line,
        name: input.name.trim(),
        description: input.description?.trim() || null,
        scheduleDefaults: input.scheduleDefaults,
        createdByUserId: input.actorUserId,
        updatedByUserId: input.actorUserId
      },
      include: mesPlannerTemplateInclude
    });

    await createAuditEvent(tx, {
      actorUserId: input.actorUserId,
      action: "mes.planner_template_created",
      entityType: "mes_planner_template",
      entityId: template.id,
      metadata: {
        line: template.line,
        name: template.name
      }
    });

    return template;
  });
}

export interface UpdatePlannerTemplateInput {
  actorUserId: string;
  templateId: string;
  name?: string;
  description?: string | null;
  scheduleDefaults?: Prisma.InputJsonValue;
  assertLineAccess?: (line: string) => void;
}

export async function updatePlannerTemplate(input: UpdatePlannerTemplateInput): Promise<PlannerTemplate> {
  const existing = await prisma.mesPlannerTemplate.findUnique({
    where: {
      id: input.templateId
    }
  });

  if (!existing) {
    throw new AppError(404, "PLANNER_TEMPLATE_NOT_FOUND", `Planner template ${input.templateId} not found`);
  }

  input.assertLineAccess?.(existing.line);

  return prisma.$transaction(async (tx) => {
    const template = await tx.mesPlannerTemplate.update({
      where: {
        id: existing.id
      },
      data: {
        name: input.name === undefined ? undefined : input.name.trim(),
        description:
          input.description === undefined
            ? undefined
            : (input.description?.trim() || null),
        scheduleDefaults:
          input.scheduleDefaults === undefined
            ? undefined
            : input.scheduleDefaults,
        updatedByUserId: input.actorUserId
      },
      include: mesPlannerTemplateInclude
    });

    await createAuditEvent(tx, {
      actorUserId: input.actorUserId,
      action: "mes.planner_template_updated",
      entityType: "mes_planner_template",
      entityId: template.id,
      metadata: {
        line: template.line,
        name: template.name
      }
    });

    return template;
  });
}

export interface DeletePlannerTemplateInput {
  actorUserId: string;
  templateId: string;
  assertLineAccess?: (line: string) => void;
}

export async function deletePlannerTemplate(input: DeletePlannerTemplateInput): Promise<void> {
  const existing = await prisma.mesPlannerTemplate.findUnique({
    where: {
      id: input.templateId
    }
  });

  if (!existing) {
    throw new AppError(404, "PLANNER_TEMPLATE_NOT_FOUND", `Planner template ${input.templateId} not found`);
  }

  input.assertLineAccess?.(existing.line);

  await prisma.$transaction(async (tx) => {
    await tx.mesPlannerTemplate.delete({
      where: {
        id: existing.id
      }
    });

    await createAuditEvent(tx, {
      actorUserId: input.actorUserId,
      action: "mes.planner_template_deleted",
      entityType: "mes_planner_template",
      entityId: existing.id,
      metadata: {
        line: existing.line,
        name: existing.name
      }
    });
  });
}

export interface DispatchScheduleInput {
  actorUserId: string;
  workOrderId: string;
  machineId?: string | null;
  scheduledStartAt?: Date | null;
  priority?: number;
  plannedDurationMinutes?: number | null;
  dueAt?: Date | null;
  schedulerNote?: string | null;
  assertLineAccess?: (line: string) => void;
  assertMachineLine?: (machineId: string, line: string) => Promise<void>;
  assertPlanningLockouts?: (params: {
    line: string;
    machineId: string | null;
    scheduledStartAt: Date | null;
    scheduledEndAt: Date | null;
  }) => Promise<void>;
}

export async function updateDispatchSchedule(input: DispatchScheduleInput): Promise<PlannerWorkOrder> {
  const existing = await prisma.workOrder.findUnique({
    where: { id: input.workOrderId },
    include: workOrderBaseInclude
  });

  if (!existing) {
    throw new AppError(404, "WORK_ORDER_NOT_FOUND", `Work order ${input.workOrderId} not found`);
  }

  input.assertLineAccess?.(existing.line);

  const machineId = input.machineId === undefined ? undefined : input.machineId;
  const nextMachineId = input.machineId === undefined ? existing.machineId : input.machineId;
  if (nextMachineId) {
    await input.assertMachineLine?.(nextMachineId, existing.line);
  }

  const nextScheduledStartAt =
    input.scheduledStartAt === undefined ? existing.scheduledStartAt : input.scheduledStartAt;
  const nextPlannedDurationMinutes =
    input.plannedDurationMinutes === undefined
      ? existing.plannedDurationMinutes
      : input.plannedDurationMinutes;
  const nextScheduledEndAt = deriveScheduledEndAt(nextScheduledStartAt, nextPlannedDurationMinutes);

  await input.assertPlanningLockouts?.({
    line: existing.line,
    machineId: nextMachineId ?? null,
    scheduledStartAt: nextScheduledStartAt,
    scheduledEndAt: nextScheduledEndAt
  });

  return prisma.$transaction(async (tx) => {
    const next = await tx.workOrder.update({
      where: { id: existing.id },
      data: {
        machineId,
        priority: input.priority === undefined ? undefined : input.priority,
        plannedDurationMinutes:
          input.plannedDurationMinutes === undefined ? undefined : input.plannedDurationMinutes,
        scheduledStartAt: input.scheduledStartAt === undefined ? undefined : input.scheduledStartAt,
        scheduledEndAt: nextScheduledEndAt,
        dueAt: input.dueAt === undefined ? undefined : input.dueAt,
        schedulerNote:
          input.schedulerNote === undefined
            ? undefined
            : (input.schedulerNote?.trim() || null)
      },
      include: workOrderBaseInclude
    });

    await createAuditEvent(tx, {
      actorUserId: input.actorUserId,
      action: "mes.dispatch_schedule_updated",
      entityType: "work_order",
      entityId: next.id,
      metadata: {
        machineId: next.machineId,
        priority: next.priority,
        plannedDurationMinutes: next.plannedDurationMinutes,
        scheduledStartAt: next.scheduledStartAt,
        scheduledEndAt: next.scheduledEndAt,
        dueAt: next.dueAt
      }
    });

    return next;
  });
}

export interface DispatchBulkScheduleItemInput {
  workOrderId: string;
  machineId?: string | null;
  scheduledStartAt?: Date | null;
  priority?: number;
  plannedDurationMinutes?: number | null;
  dueAt?: Date | null;
  schedulerNote?: string | null;
}

export interface DispatchBulkScheduleInput {
  actorUserId: string;
  line: string;
  dryRun: boolean;
  items: DispatchBulkScheduleItemInput[];
  assertMachineLine?: (machineId: string, line: string) => Promise<void>;
  assertPlanningLockouts?: (params: {
    line: string;
    machineId: string | null;
    scheduledStartAt: Date | null;
    scheduledEndAt: Date | null;
  }) => Promise<void>;
}

export interface DispatchBulkScheduleResultItem {
  workOrderId: string;
  success: boolean;
  dryRun: boolean;
  error?: {
    code: string;
    message: string;
  };
  workOrder?: PlannerWorkOrder;
}

export interface DispatchBulkScheduleResult {
  line: string;
  dryRun: boolean;
  summary: {
    total: number;
    success: number;
    failed: number;
  };
  results: DispatchBulkScheduleResultItem[];
}

export async function dispatchBulkSchedule(input: DispatchBulkScheduleInput): Promise<DispatchBulkScheduleResult> {
  const uniqueWorkOrderIds = Array.from(new Set(input.items.map((item) => item.workOrderId)));
  const existingOrders = await prisma.workOrder.findMany({
    where: {
      id: {
        in: uniqueWorkOrderIds
      }
    },
    include: workOrderBaseInclude
  });

  const existingById = new Map(existingOrders.map((order) => [order.id, order]));

  const results: DispatchBulkScheduleResultItem[] = [];

  for (const item of input.items) {
    const existing = existingById.get(item.workOrderId);
    if (!existing) {
      results.push({
        workOrderId: item.workOrderId,
        success: false,
        dryRun: input.dryRun,
        error: {
          code: "WORK_ORDER_NOT_FOUND",
          message: `Work order ${item.workOrderId} not found`
        }
      });
      continue;
    }

    if (existing.line !== input.line) {
      results.push({
        workOrderId: item.workOrderId,
        success: false,
        dryRun: input.dryRun,
        error: {
          code: "WORK_ORDER_LINE_MISMATCH",
          message: `Work order ${existing.id} is assigned to ${existing.line}, not ${input.line}`
        }
      });
      continue;
    }

    try {
      const nextMachineId = item.machineId === undefined ? existing.machineId : item.machineId;
      if (nextMachineId) {
        await input.assertMachineLine?.(nextMachineId, existing.line);
      }

      const nextScheduledStartAt =
        item.scheduledStartAt === undefined ? existing.scheduledStartAt : item.scheduledStartAt;
      const nextPlannedDurationMinutes =
        item.plannedDurationMinutes === undefined
          ? existing.plannedDurationMinutes
          : item.plannedDurationMinutes;
      const nextPriority = item.priority === undefined ? existing.priority : item.priority;
      const nextDueAt = item.dueAt === undefined ? existing.dueAt : item.dueAt;
      const nextSchedulerNote =
        item.schedulerNote === undefined
          ? existing.schedulerNote
          : (item.schedulerNote?.trim() || null);
      const nextScheduledEndAt = deriveScheduledEndAt(nextScheduledStartAt, nextPlannedDurationMinutes);

      await input.assertPlanningLockouts?.({
        line: existing.line,
        machineId: nextMachineId ?? null,
        scheduledStartAt: nextScheduledStartAt,
        scheduledEndAt: nextScheduledEndAt
      });

      if (input.dryRun) {
        const preview = {
          ...existing,
          machineId: nextMachineId ?? null,
          priority: nextPriority,
          plannedDurationMinutes: nextPlannedDurationMinutes,
          scheduledStartAt: nextScheduledStartAt,
          scheduledEndAt: nextScheduledEndAt,
          dueAt: nextDueAt,
          schedulerNote: nextSchedulerNote
        };

        results.push({
          workOrderId: existing.id,
          success: true,
          dryRun: true,
          workOrder: preview
        });
        continue;
      }

      const updated = await prisma.$transaction(async (tx) => {
        const next = await tx.workOrder.update({
          where: {
            id: existing.id
          },
          data: {
            machineId: item.machineId === undefined ? undefined : item.machineId,
            priority: item.priority === undefined ? undefined : item.priority,
            plannedDurationMinutes:
              item.plannedDurationMinutes === undefined ? undefined : item.plannedDurationMinutes,
            scheduledStartAt:
              item.scheduledStartAt === undefined ? undefined : item.scheduledStartAt,
            scheduledEndAt: nextScheduledEndAt,
            dueAt: item.dueAt === undefined ? undefined : item.dueAt,
            schedulerNote:
              item.schedulerNote === undefined
                ? undefined
                : (item.schedulerNote?.trim() || null)
          },
          include: workOrderBaseInclude
        });

        await createAuditEvent(tx, {
          actorUserId: input.actorUserId,
          action: "mes.dispatch_schedule_updated",
          entityType: "work_order",
          entityId: next.id,
          metadata: {
            bulk: true,
            machineId: next.machineId,
            priority: next.priority,
            plannedDurationMinutes: next.plannedDurationMinutes,
            scheduledStartAt: next.scheduledStartAt,
            scheduledEndAt: next.scheduledEndAt,
            dueAt: next.dueAt
          }
        });

        return next;
      });

      results.push({
        workOrderId: existing.id,
        success: true,
        dryRun: false,
        workOrder: updated
      });
    } catch (error) {
      if (error instanceof AppError) {
        results.push({
          workOrderId: item.workOrderId,
          success: false,
          dryRun: input.dryRun,
          error: {
            code: error.code,
            message: error.message
          }
        });
        continue;
      }

      results.push({
        workOrderId: item.workOrderId,
        success: false,
        dryRun: input.dryRun,
        error: {
          code: "BULK_SCHEDULE_FAILED",
          message: "Unexpected error while applying bulk schedule"
        }
      });
    }
  }

  const successCount = results.filter((item) => item.success).length;
  return {
    line: input.line,
    dryRun: input.dryRun,
    summary: {
      total: results.length,
      success: successCount,
      failed: results.length - successCount
    },
    results
  };
}
