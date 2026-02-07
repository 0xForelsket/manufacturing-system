import {
  MaintenanceWindowStatus,
  MesExceptionStatus,
  PmTaskStatus,
  Prisma,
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
  assertPlanningLockouts,
  buildMaintenanceOverlapMap,
  buildPmLockoutMap,
  buildScheduleConflictMap,
  deriveScheduledEndAt,
  dispatchBoardQuerySchema,
  dispatchBulkScheduleBodySchema,
  dispatchScheduleBodySchema,
  plannerTemplateCreateBodySchema,
  plannerTemplateParamsSchema,
  plannerTemplateQuerySchema,
  plannerTemplateUpdateBodySchema,
  workOrderParamsSchema
} from "./schemas.js";
import {
  isLatePlannedWorkOrder,
  mapMesPlannerTemplate,
  mapWorkOrder
} from "./mappers.js";

export const plannerRoutes = Router();
const mesRouter = plannerRoutes;

mesRouter.get("/mes/dispatch/board", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = dispatchBoardQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    const items = await prisma.workOrder.findMany({
      where: {
        line: query.line,
        status: query.includeCompleted ? undefined : { notIn: [WorkOrderStatus.completed, WorkOrderStatus.cancelled] }
      },
      orderBy: [
        { status: "asc" },
        { priority: "desc" },
        { dueAt: "asc" },
        { scheduledStartAt: "asc" },
        { createdAt: "desc" }
      ],
      take: query.limit,
      include: {
        machine: {
          select: {
            id: true,
            name: true,
            line: true
          }
        },
        createdBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        startedBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        completedBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        operations: {
          orderBy: { sequence: "asc" },
          include: {
            assignedUser: {
              select: {
                id: true,
                displayName: true,
                email: true
              }
            }
          }
        }
      }
    });

    const conflictMap = buildScheduleConflictMap(items);
    const now = new Date();
    const [openExceptions, maintenanceWindows, pmLockoutTasks] = await Promise.all([
      prisma.mesException.count({
        where: {
          line: query.line,
          status: {
            in: [MesExceptionStatus.open, MesExceptionStatus.acknowledged]
          }
        }
      }),
      prisma.maintenanceWindow.findMany({
        where: {
          line: query.line,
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
          line: query.line,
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
    const maintenanceMap = buildMaintenanceOverlapMap(items, maintenanceWindows);
    const pmLockoutMap = buildPmLockoutMap(items, pmLockoutTasks);

    const summary = items.reduce(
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

    res.status(200).json({
      line: query.line,
      summary,
      items: items.map((item) => ({
        ...mapWorkOrder(item),
        isLate: isLatePlannedWorkOrder(item),
        conflictWorkOrderIds: conflictMap.get(item.id) ?? [],
        maintenanceWindowIds: maintenanceMap.get(item.id) ?? [],
        pmLockoutTaskIds: pmLockoutMap.get(item.id) ?? [],
        isPlanningLocked:
          (maintenanceMap.get(item.id)?.length ?? 0) > 0 ||
          (pmLockoutMap.get(item.id)?.length ?? 0) > 0
      }))
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/planner/templates", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = plannerTemplateQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    const items = await prisma.mesPlannerTemplate.findMany({
      where: {
        line: query.line
      },
      orderBy: [{ name: "asc" }],
      take: query.limit,
      include: {
        createdBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        updatedBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        }
      }
    });

    res.status(200).json({
      items: items.map(mapMesPlannerTemplate)
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.post("/mes/planner/templates", requirePermission("mes:plan"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = plannerTemplateCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    const created = await prisma.$transaction(async (tx) => {
      const template = await tx.mesPlannerTemplate.create({
        data: {
          line: body.line,
          name: body.name.trim(),
          description: body.description?.trim() || null,
          scheduleDefaults: body.scheduleDefaults as Prisma.InputJsonValue,
          createdByUserId: auth.user.id,
          updatedByUserId: auth.user.id
        },
        include: {
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          updatedBy: {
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

    res.status(201).json(mapMesPlannerTemplate(created));
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      next(new AppError(409, "PLANNER_TEMPLATE_CONFLICT", "Template name already exists for this line"));
      return;
    }

    next(error);
  }
});

mesRouter.patch("/mes/planner/templates/:templateId", requirePermission("mes:plan"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { templateId } = plannerTemplateParamsSchema.parse(req.params);
    const body = plannerTemplateUpdateBodySchema.parse(req.body);

    const existing = await prisma.mesPlannerTemplate.findUnique({
      where: {
        id: templateId
      }
    });

    if (!existing) {
      throw new AppError(404, "PLANNER_TEMPLATE_NOT_FOUND", `Planner template ${templateId} not found`);
    }

    assertLineScope(req, existing.line);

    const updated = await prisma.$transaction(async (tx) => {
      const template = await tx.mesPlannerTemplate.update({
        where: {
          id: existing.id
        },
        data: {
          name: body.name === undefined ? undefined : body.name.trim(),
          description:
            body.description === undefined
              ? undefined
              : (body.description?.trim() || null),
          scheduleDefaults:
            body.scheduleDefaults === undefined
              ? undefined
              : (body.scheduleDefaults as Prisma.InputJsonValue),
          updatedByUserId: auth.user.id
        },
        include: {
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          updatedBy: {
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

    res.status(200).json(mapMesPlannerTemplate(updated));
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      next(new AppError(409, "PLANNER_TEMPLATE_CONFLICT", "Template name already exists for this line"));
      return;
    }

    next(error);
  }
});

mesRouter.delete("/mes/planner/templates/:templateId", requirePermission("mes:plan"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { templateId } = plannerTemplateParamsSchema.parse(req.params);

    const existing = await prisma.mesPlannerTemplate.findUnique({
      where: {
        id: templateId
      }
    });

    if (!existing) {
      throw new AppError(404, "PLANNER_TEMPLATE_NOT_FOUND", `Planner template ${templateId} not found`);
    }

    assertLineScope(req, existing.line);

    await prisma.$transaction(async (tx) => {
      await tx.mesPlannerTemplate.delete({
        where: {
          id: existing.id
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "mes.planner_template_deleted",
        entityType: "mes_planner_template",
        entityId: existing.id,
        metadata: {
          line: existing.line,
          name: existing.name
        }
      });
    });

    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

mesRouter.patch("/mes/dispatch/work-orders/:workOrderId/schedule", requirePermission("mes:plan"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { workOrderId } = workOrderParamsSchema.parse(req.params);
    const body = dispatchScheduleBodySchema.parse(req.body);

    const existing = await prisma.workOrder.findUnique({
      where: { id: workOrderId },
      include: {
        machine: {
          select: {
            id: true,
            name: true,
            line: true
          }
        },
        createdBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        startedBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        completedBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        operations: {
          orderBy: { sequence: "asc" },
          include: {
            assignedUser: {
              select: {
                id: true,
                displayName: true,
                email: true
              }
            }
          }
        }
      }
    });

    if (!existing) {
      throw new AppError(404, "WORK_ORDER_NOT_FOUND", `Work order ${workOrderId} not found`);
    }

    assertLineScope(req, existing.line);

    const machineId = body.machineId === undefined ? undefined : body.machineId;
    const nextMachineId = body.machineId === undefined ? existing.machineId : body.machineId;
    if (nextMachineId) {
      await assertMachineMatchesLine(nextMachineId, existing.line);
    }

    const nextScheduledStartAt =
      body.scheduledStartAt === undefined ? existing.scheduledStartAt : body.scheduledStartAt;
    const nextPlannedDurationMinutes =
      body.plannedDurationMinutes === undefined
        ? existing.plannedDurationMinutes
        : body.plannedDurationMinutes;
    const nextScheduledEndAt = deriveScheduledEndAt(nextScheduledStartAt, nextPlannedDurationMinutes);

    await assertPlanningLockouts({
      line: existing.line,
      machineId: nextMachineId ?? null,
      scheduledStartAt: nextScheduledStartAt,
      scheduledEndAt: nextScheduledEndAt
    });

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.workOrder.update({
        where: { id: existing.id },
        data: {
          machineId,
          priority: body.priority === undefined ? undefined : body.priority,
          plannedDurationMinutes:
            body.plannedDurationMinutes === undefined ? undefined : body.plannedDurationMinutes,
          scheduledStartAt: body.scheduledStartAt === undefined ? undefined : body.scheduledStartAt,
          scheduledEndAt: nextScheduledEndAt,
          dueAt: body.dueAt === undefined ? undefined : body.dueAt,
          schedulerNote:
            body.schedulerNote === undefined
              ? undefined
              : (body.schedulerNote?.trim() || null)
        },
        include: {
          machine: {
            select: {
              id: true,
              name: true,
              line: true
            }
          },
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          startedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          completedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          operations: {
            orderBy: { sequence: "asc" },
            include: {
              assignedUser: {
                select: {
                  id: true,
                  displayName: true,
                  email: true
                }
              }
            }
          }
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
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

    res.status(200).json(mapWorkOrder(updated));
  } catch (error) {
    next(error);
  }
});

mesRouter.post("/mes/dispatch/work-orders/bulk-schedule", requirePermission("mes:plan"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = dispatchBulkScheduleBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    const uniqueWorkOrderIds = Array.from(new Set(body.items.map((item) => item.workOrderId)));
    const existingOrders = await prisma.workOrder.findMany({
      where: {
        id: {
          in: uniqueWorkOrderIds
        }
      },
      include: {
        machine: {
          select: {
            id: true,
            name: true,
            line: true
          }
        },
        createdBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        startedBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        completedBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        operations: {
          orderBy: {
            sequence: "asc"
          },
          include: {
            assignedUser: {
              select: {
                id: true,
                displayName: true,
                email: true
              }
            }
          }
        }
      }
    });
    const existingById = new Map(existingOrders.map((order) => [order.id, order]));

    const results: Array<{
      workOrderId: string;
      success: boolean;
      dryRun: boolean;
      error?: { code: string; message: string };
      workOrder?: ReturnType<typeof mapWorkOrder>;
    }> = [];

    for (const item of body.items) {
      const existing = existingById.get(item.workOrderId);
      if (!existing) {
        results.push({
          workOrderId: item.workOrderId,
          success: false,
          dryRun: body.dryRun,
          error: {
            code: "WORK_ORDER_NOT_FOUND",
            message: `Work order ${item.workOrderId} not found`
          }
        });
        continue;
      }

      if (existing.line !== body.line) {
        results.push({
          workOrderId: item.workOrderId,
          success: false,
          dryRun: body.dryRun,
          error: {
            code: "WORK_ORDER_LINE_MISMATCH",
            message: `Work order ${existing.id} is assigned to ${existing.line}, not ${body.line}`
          }
        });
        continue;
      }

      try {
        const nextMachineId = item.machineId === undefined ? existing.machineId : item.machineId;
        if (nextMachineId) {
          await assertMachineMatchesLine(nextMachineId, existing.line);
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

        await assertPlanningLockouts({
          line: existing.line,
          machineId: nextMachineId ?? null,
          scheduledStartAt: nextScheduledStartAt,
          scheduledEndAt: nextScheduledEndAt
        });

        if (body.dryRun) {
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
            workOrder: mapWorkOrder(preview)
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
            include: {
              machine: {
                select: {
                  id: true,
                  name: true,
                  line: true
                }
              },
              createdBy: {
                select: {
                  id: true,
                  displayName: true,
                  email: true
                }
              },
              startedBy: {
                select: {
                  id: true,
                  displayName: true,
                  email: true
                }
              },
              completedBy: {
                select: {
                  id: true,
                  displayName: true,
                  email: true
                }
              },
              operations: {
                orderBy: {
                  sequence: "asc"
                },
                include: {
                  assignedUser: {
                    select: {
                      id: true,
                      displayName: true,
                      email: true
                    }
                  }
                }
              }
            }
          });

          await createAuditEvent(tx, {
            actorUserId: auth.user.id,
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
          workOrder: mapWorkOrder(updated)
        });
      } catch (error) {
        if (error instanceof AppError) {
          results.push({
            workOrderId: item.workOrderId,
            success: false,
            dryRun: body.dryRun,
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
          dryRun: body.dryRun,
          error: {
            code: "BULK_SCHEDULE_FAILED",
            message: "Unexpected error while applying bulk schedule"
          }
        });
      }
    }

    const successCount = results.filter((item) => item.success).length;
    res.status(200).json({
      line: body.line,
      dryRun: body.dryRun,
      summary: {
        total: results.length,
        success: successCount,
        failed: results.length - successCount
      },
      results
    });
  } catch (error) {
    next(error);
  }
});
