import {
  ChangeoverRunStatus,
  MaintenanceWindowStatus,
  PmTaskStatus,
  Prisma
} from "@prisma/client";
import { Router } from "express";
import { assertLineScope, requireAuthContext } from "../../auth/permissions.js";
import { AppError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { requirePermission } from "../../middleware/rbac.js";
import { createAuditEvent } from "../../services/audit-service.js";
import {
  assertMachineMatchesLine,
  calculateMinutesBetween,
  canTransitionStatus,
  changeoverRunCompleteBodySchema,
  changeoverRunCreateBodySchema,
  changeoverRunListQuerySchema,
  changeoverRunParamsSchema,
  changeoverRunStartBodySchema,
  changeoverStandardCreateBodySchema,
  changeoverStandardListQuerySchema,
  changeoverStandardParamsSchema,
  changeoverStandardUpdateBodySchema,
  maintenanceWindowCreateBodySchema,
  maintenanceWindowListQuerySchema,
  maintenanceWindowParamsSchema,
  maintenanceWindowStatusBodySchema,
  mapChangeoverRun,
  mapChangeoverStandard,
  mapMaintenanceWindow,
  mapPmTask,
  pmTaskCreateBodySchema,
  pmTaskListQuerySchema,
  pmTaskParamsSchema,
  pmTaskStatusBodySchema,
  validChangeoverRunTransitions,
  validMaintenanceWindowTransitions,
  validPmTaskTransitions
} from "../mes.js";

export const maintenanceRoutes = Router();
const mesRouter = maintenanceRoutes;

mesRouter.post("/mes/changeover-standards", requirePermission("mes:plan"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = changeoverStandardCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    if (body.machineId) {
      await assertMachineMatchesLine(body.machineId, body.line);
    }

    const created = await prisma.$transaction(async (tx) => {
      const standard = await tx.changeoverStandard.create({
        data: {
          line: body.line,
          machineId: body.machineId,
          name: body.name.trim(),
          description: body.description?.trim(),
          expectedMinutes: body.expectedMinutes,
          steps: body.steps ? (body.steps as Prisma.InputJsonValue) : undefined,
          active: true,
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
        action: "mes.changeover_standard_created",
        entityType: "changeover_standard",
        entityId: standard.id,
        metadata: {
          line: standard.line,
          machineId: standard.machineId,
          expectedMinutes: standard.expectedMinutes
        }
      });

      return standard;
    });

    res.status(201).json(mapChangeoverStandard(created));
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/changeover-standards", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = changeoverStandardListQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    if (query.machineId) {
      await assertMachineMatchesLine(query.machineId, query.line);
    }

    const items = await prisma.changeoverStandard.findMany({
      where: {
        line: query.line,
        machineId: query.machineId,
        active: query.active
      },
      orderBy: [{ active: "desc" }, { expectedMinutes: "asc" }, { createdAt: "desc" }],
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
      items: items.map(mapChangeoverStandard)
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.patch("/mes/changeover-standards/:standardId", requirePermission("mes:plan"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { standardId } = changeoverStandardParamsSchema.parse(req.params);
    const body = changeoverStandardUpdateBodySchema.parse(req.body);

    const existing = await prisma.changeoverStandard.findUnique({
      where: { id: standardId },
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

    if (!existing) {
      throw new AppError(404, "CHANGEOVER_STANDARD_NOT_FOUND", `Changeover standard ${standardId} not found`);
    }

    assertLineScope(req, existing.line);

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.changeoverStandard.update({
        where: { id: existing.id },
        data: {
          name: body.name === undefined ? undefined : body.name.trim(),
          description:
            body.description === undefined
              ? undefined
              : (body.description?.trim() || null),
          expectedMinutes: body.expectedMinutes,
          steps: body.steps === undefined ? undefined : (body.steps as Prisma.InputJsonValue),
          active: body.active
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
        action: "mes.changeover_standard_updated",
        entityType: "changeover_standard",
        entityId: next.id,
        metadata: {
          name: next.name,
          expectedMinutes: next.expectedMinutes,
          active: next.active
        }
      });

      return next;
    });

    res.status(200).json(mapChangeoverStandard(updated));
  } catch (error) {
    next(error);
  }
});

mesRouter.post("/mes/changeover-runs", requirePermission("mes:plan"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = changeoverRunCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    if (body.machineId) {
      await assertMachineMatchesLine(body.machineId, body.line);
    }

    const [workOrder, standard] = await Promise.all([
      body.workOrderId
        ? prisma.workOrder.findUnique({
            where: { id: body.workOrderId },
            select: {
              id: true,
              line: true,
              machineId: true
            }
          })
        : Promise.resolve(null),
      body.standardId
        ? prisma.changeoverStandard.findUnique({
            where: { id: body.standardId },
            select: {
              id: true,
              line: true,
              machineId: true,
              expectedMinutes: true
            }
          })
        : Promise.resolve(null)
    ]);

    if (body.workOrderId && !workOrder) {
      throw new AppError(404, "WORK_ORDER_NOT_FOUND", `Work order ${body.workOrderId} not found`);
    }

    if (workOrder && workOrder.line !== body.line) {
      throw new AppError(409, "WORK_ORDER_LINE_MISMATCH", `Work order ${workOrder.id} is assigned to ${workOrder.line}, not ${body.line}`);
    }

    if (body.standardId && !standard) {
      throw new AppError(404, "CHANGEOVER_STANDARD_NOT_FOUND", `Changeover standard ${body.standardId} not found`);
    }

    if (standard && standard.line !== body.line) {
      throw new AppError(409, "CHANGEOVER_STANDARD_LINE_MISMATCH", `Standard ${standard.id} is assigned to ${standard.line}, not ${body.line}`);
    }

    const expectedMinutes = body.expectedMinutes ?? standard?.expectedMinutes;
    if (!expectedMinutes) {
      throw new AppError(422, "VALIDATION_ERROR", "expectedMinutes is required when no standard is provided");
    }

    const machineId = body.machineId ?? workOrder?.machineId ?? standard?.machineId ?? undefined;
    if (machineId) {
      await assertMachineMatchesLine(machineId, body.line);
    }

    const created = await prisma.$transaction(async (tx) => {
      const run = await tx.changeoverRun.create({
        data: {
          line: body.line,
          machineId,
          workOrderId: body.workOrderId,
          standardId: body.standardId,
          status: ChangeoverRunStatus.planned,
          plannedStartAt: body.plannedStartAt,
          expectedMinutes,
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
          },
          closedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          standard: {
            select: {
              id: true,
              name: true,
              expectedMinutes: true
            }
          }
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "mes.changeover_run_planned",
        entityType: "changeover_run",
        entityId: run.id,
        metadata: {
          line: run.line,
          machineId: run.machineId,
          workOrderId: run.workOrderId,
          standardId: run.standardId,
          expectedMinutes: run.expectedMinutes
        }
      });

      return run;
    });

    res.status(201).json(mapChangeoverRun(created));
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/changeover-runs", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = changeoverRunListQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    if (query.machineId) {
      await assertMachineMatchesLine(query.machineId, query.line);
    }

    const items = await prisma.changeoverRun.findMany({
      where: {
        line: query.line,
        status: query.status,
        machineId: query.machineId,
        workOrderId: query.workOrderId
      },
      orderBy: [{ status: "asc" }, { plannedStartAt: "asc" }, { createdAt: "desc" }],
      take: query.limit,
      include: {
        createdBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        closedBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        standard: {
          select: {
            id: true,
            name: true,
            expectedMinutes: true
          }
        }
      }
    });

    const summary = items.reduce(
      (acc, item) => {
        if (item.status === ChangeoverRunStatus.planned) {
          acc.planned += 1;
        } else if (item.status === ChangeoverRunStatus.in_progress) {
          acc.inProgress += 1;
        } else if (item.status === ChangeoverRunStatus.completed) {
          acc.completed += 1;
        } else if (item.status === ChangeoverRunStatus.cancelled) {
          acc.cancelled += 1;
        }

        if (item.setupLossMinutes !== null) {
          acc.totalSetupLossMinutes += item.setupLossMinutes;
          if (item.setupLossMinutes > 0) {
            acc.positiveSetupLossMinutes += item.setupLossMinutes;
          }
        }

        return acc;
      },
      {
        planned: 0,
        inProgress: 0,
        completed: 0,
        cancelled: 0,
        totalSetupLossMinutes: 0,
        positiveSetupLossMinutes: 0
      }
    );

    res.status(200).json({
      summary,
      items: items.map(mapChangeoverRun)
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.patch("/mes/changeover-runs/:runId/start", requirePermission("mes:execute"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { runId } = changeoverRunParamsSchema.parse(req.params);
    const body = changeoverRunStartBodySchema.parse(req.body);

    const existing = await prisma.changeoverRun.findUnique({
      where: { id: runId }
    });

    if (!existing) {
      throw new AppError(404, "CHANGEOVER_RUN_NOT_FOUND", `Changeover run ${runId} not found`);
    }

    assertLineScope(req, existing.line);

    if (!canTransitionStatus(existing.status, ChangeoverRunStatus.in_progress, validChangeoverRunTransitions)) {
      throw new AppError(409, "INVALID_CHANGEOVER_RUN_STATUS_TRANSITION", `Cannot transition ${existing.status} -> in_progress`);
    }

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.changeoverRun.update({
        where: { id: existing.id },
        data: {
          status: ChangeoverRunStatus.in_progress,
          startedAt: existing.startedAt ?? body.startedAt ?? new Date(),
          note: body.note === undefined ? existing.note : (body.note.trim() || null)
        },
        include: {
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          closedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          standard: {
            select: {
              id: true,
              name: true,
              expectedMinutes: true
            }
          }
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "mes.changeover_run_started",
        entityType: "changeover_run",
        entityId: next.id,
        metadata: {
          fromStatus: existing.status,
          toStatus: next.status,
          startedAt: next.startedAt
        }
      });

      return next;
    });

    res.status(200).json(mapChangeoverRun(updated));
  } catch (error) {
    next(error);
  }
});

mesRouter.patch("/mes/changeover-runs/:runId/complete", requirePermission("mes:execute"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { runId } = changeoverRunParamsSchema.parse(req.params);
    const body = changeoverRunCompleteBodySchema.parse(req.body);

    const existing = await prisma.changeoverRun.findUnique({
      where: { id: runId }
    });

    if (!existing) {
      throw new AppError(404, "CHANGEOVER_RUN_NOT_FOUND", `Changeover run ${runId} not found`);
    }

    assertLineScope(req, existing.line);

    if (!canTransitionStatus(existing.status, ChangeoverRunStatus.completed, validChangeoverRunTransitions)) {
      throw new AppError(409, "INVALID_CHANGEOVER_RUN_STATUS_TRANSITION", `Cannot transition ${existing.status} -> completed`);
    }

    const startedAt = existing.startedAt ?? new Date();
    const endedAt = body.endedAt ?? new Date();
    if (endedAt.getTime() < startedAt.getTime()) {
      throw new AppError(409, "INVALID_CHANGEOVER_TIMESTAMPS", "endedAt cannot be earlier than startedAt");
    }

    const actualMinutes = calculateMinutesBetween(startedAt, endedAt);
    const setupLossMinutes = actualMinutes - existing.expectedMinutes;

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.changeoverRun.update({
        where: { id: existing.id },
        data: {
          status: ChangeoverRunStatus.completed,
          startedAt,
          endedAt,
          actualMinutes,
          setupLossMinutes,
          note: body.note === undefined ? existing.note : (body.note.trim() || null),
          closedByUserId: auth.user.id
        },
        include: {
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          closedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          standard: {
            select: {
              id: true,
              name: true,
              expectedMinutes: true
            }
          }
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "mes.changeover_run_completed",
        entityType: "changeover_run",
        entityId: next.id,
        metadata: {
          fromStatus: existing.status,
          toStatus: next.status,
          expectedMinutes: next.expectedMinutes,
          actualMinutes: next.actualMinutes,
          setupLossMinutes: next.setupLossMinutes
        }
      });

      return next;
    });

    res.status(200).json(mapChangeoverRun(updated));
  } catch (error) {
    next(error);
  }
});

mesRouter.post("/mes/maintenance-windows", requirePermission("mes:plan"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = maintenanceWindowCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    if (body.machineId) {
      await assertMachineMatchesLine(body.machineId, body.line);
    }

    if (body.endsAt.getTime() <= body.startsAt.getTime()) {
      throw new AppError(422, "INVALID_MAINTENANCE_WINDOW", "endsAt must be greater than startsAt");
    }

    const created = await prisma.$transaction(async (tx) => {
      const window = await tx.maintenanceWindow.create({
        data: {
          line: body.line,
          machineId: body.machineId,
          title: body.title.trim(),
          reason: body.reason?.trim() || null,
          startsAt: body.startsAt,
          endsAt: body.endsAt,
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
          closedBy: {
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
        action: "mes.maintenance_window_created",
        entityType: "maintenance_window",
        entityId: window.id,
        metadata: {
          line: window.line,
          machineId: window.machineId,
          startsAt: window.startsAt,
          endsAt: window.endsAt
        }
      });

      return window;
    });

    res.status(201).json(mapMaintenanceWindow(created));
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/maintenance-windows", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = maintenanceWindowListQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    if (query.machineId) {
      await assertMachineMatchesLine(query.machineId, query.line);
    }

    const items = await prisma.maintenanceWindow.findMany({
      where: {
        line: query.line,
        machineId: query.machineId,
        status: query.status,
        endsAt: query.includePast ? undefined : { gte: new Date() }
      },
      orderBy: [{ status: "asc" }, { startsAt: "asc" }, { createdAt: "desc" }],
      take: query.limit,
      include: {
        createdBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        closedBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        }
      }
    });

    res.status(200).json({
      items: items.map(mapMaintenanceWindow)
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.patch("/mes/maintenance-windows/:windowId/status", requirePermission("mes:plan"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { windowId } = maintenanceWindowParamsSchema.parse(req.params);
    const body = maintenanceWindowStatusBodySchema.parse(req.body);

    const existing = await prisma.maintenanceWindow.findUnique({
      where: { id: windowId }
    });

    if (!existing) {
      throw new AppError(404, "MAINTENANCE_WINDOW_NOT_FOUND", `Maintenance window ${windowId} not found`);
    }

    assertLineScope(req, existing.line);

    if (!canTransitionStatus(existing.status, body.status, validMaintenanceWindowTransitions)) {
      throw new AppError(
        409,
        "INVALID_MAINTENANCE_WINDOW_STATUS_TRANSITION",
        `Cannot transition ${existing.status} -> ${body.status}`
      );
    }

    const shouldClose = body.status === MaintenanceWindowStatus.completed || body.status === MaintenanceWindowStatus.cancelled;
    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.maintenanceWindow.update({
        where: { id: existing.id },
        data: {
          status: body.status,
          closedAt: shouldClose ? new Date() : existing.closedAt,
          closedByUserId: shouldClose ? auth.user.id : existing.closedByUserId,
          closureNote:
            body.closureNote === undefined ? existing.closureNote : (body.closureNote.trim() || null)
        },
        include: {
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          closedBy: {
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
        action: "mes.maintenance_window_status_updated",
        entityType: "maintenance_window",
        entityId: next.id,
        metadata: {
          fromStatus: existing.status,
          toStatus: next.status,
          closureNote: next.closureNote
        }
      });

      return next;
    });

    res.status(200).json(mapMaintenanceWindow(updated));
  } catch (error) {
    next(error);
  }
});

mesRouter.post("/mes/pm-tasks", requirePermission("mes:manage"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = pmTaskCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    if (body.machineId) {
      await assertMachineMatchesLine(body.machineId, body.line);
    }

    const created = await prisma.$transaction(async (tx) => {
      const task = await tx.pmTask.create({
        data: {
          line: body.line,
          machineId: body.machineId,
          title: body.title.trim(),
          description: body.description?.trim() || null,
          dueAt: body.dueAt,
          status: PmTaskStatus.open,
          lockPlanning: body.lockPlanning,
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
        action: "mes.pm_task_created",
        entityType: "pm_task",
        entityId: task.id,
        metadata: {
          line: task.line,
          machineId: task.machineId,
          dueAt: task.dueAt,
          lockPlanning: task.lockPlanning
        }
      });

      return task;
    });

    res.status(201).json(mapPmTask(created));
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/pm-tasks", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = pmTaskListQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    if (query.machineId) {
      await assertMachineMatchesLine(query.machineId, query.line);
    }

    const items = await prisma.pmTask.findMany({
      where: {
        line: query.line,
        machineId: query.machineId,
        status: query.status,
        lockPlanning: query.lockPlanning
      },
      orderBy: [{ status: "asc" }, { dueAt: "asc" }, { createdAt: "desc" }],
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
      items: items.map(mapPmTask)
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.patch("/mes/pm-tasks/:taskId/status", requirePermission("mes:manage"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { taskId } = pmTaskParamsSchema.parse(req.params);
    const body = pmTaskStatusBodySchema.parse(req.body);

    const existing = await prisma.pmTask.findUnique({
      where: { id: taskId }
    });

    if (!existing) {
      throw new AppError(404, "PM_TASK_NOT_FOUND", `PM task ${taskId} not found`);
    }

    assertLineScope(req, existing.line);

    if (!canTransitionStatus(existing.status, body.status, validPmTaskTransitions)) {
      throw new AppError(
        409,
        "INVALID_PM_TASK_STATUS_TRANSITION",
        `Cannot transition ${existing.status} -> ${body.status}`
      );
    }

    const resolving = body.status === PmTaskStatus.resolved || body.status === PmTaskStatus.cancelled;
    if (resolving && existing.status !== body.status && !body.resolutionNote?.trim()) {
      throw new AppError(422, "PM_RESOLUTION_NOTE_REQUIRED", "resolutionNote is required when resolving or cancelling PM tasks");
    }

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.pmTask.update({
        where: { id: existing.id },
        data: {
          status: body.status,
          lockPlanning: body.lockPlanning === undefined ? undefined : body.lockPlanning,
          resolvedAt: resolving ? new Date() : existing.resolvedAt,
          resolvedByUserId: resolving ? auth.user.id : existing.resolvedByUserId,
          resolutionNote:
            body.resolutionNote === undefined
              ? existing.resolutionNote
              : (body.resolutionNote.trim() || null)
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
        action: "mes.pm_task_status_updated",
        entityType: "pm_task",
        entityId: next.id,
        metadata: {
          fromStatus: existing.status,
          toStatus: next.status,
          lockPlanning: next.lockPlanning,
          resolutionNote: next.resolutionNote
        }
      });

      return next;
    });

    res.status(200).json(mapPmTask(updated));
  } catch (error) {
    next(error);
  }
});
