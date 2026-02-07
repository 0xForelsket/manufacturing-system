import { Prisma } from "@prisma/client";
import { Router } from "express";
import { assertLineScope, requireAuthContext } from "../../auth/permissions.js";
import { AppError } from "../../lib/errors.js";
import { requirePermission } from "../../middleware/rbac.js";
import {
  createPlannerTemplate,
  deletePlannerTemplate,
  dispatchBulkSchedule,
  getDispatchBoard,
  listPlannerTemplates,
  updateDispatchSchedule,
  updatePlannerTemplate
} from "../../services/mes/planner-service.js";
import {
  assertMachineMatchesLine,
  assertPlanningLockouts,
  dispatchBoardQuerySchema,
  dispatchBulkScheduleBodySchema,
  dispatchScheduleBodySchema,
  plannerTemplateCreateBodySchema,
  plannerTemplateParamsSchema,
  plannerTemplateQuerySchema,
  plannerTemplateUpdateBodySchema,
  workOrderParamsSchema
} from "./schemas.js";
import { mapMesPlannerTemplate, mapWorkOrder } from "./mappers.js";

export const plannerRoutes = Router();
const mesRouter = plannerRoutes;

mesRouter.get("/mes/dispatch/board", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = dispatchBoardQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    const board = await getDispatchBoard({
      line: query.line,
      includeCompleted: query.includeCompleted,
      limit: query.limit
    });

    res.status(200).json({
      line: board.line,
      summary: board.summary,
      items: board.items.map((item) => ({
        ...mapWorkOrder(item.workOrder),
        isLate: item.isLate,
        conflictWorkOrderIds: item.conflictWorkOrderIds,
        maintenanceWindowIds: item.maintenanceWindowIds,
        pmLockoutTaskIds: item.pmLockoutTaskIds,
        isPlanningLocked: item.isPlanningLocked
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

    const items = await listPlannerTemplates({
      line: query.line,
      limit: query.limit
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

    const created = await createPlannerTemplate({
      actorUserId: auth.user.id,
      line: body.line,
      name: body.name,
      description: body.description,
      scheduleDefaults: body.scheduleDefaults as Prisma.InputJsonValue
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

    const updated = await updatePlannerTemplate({
      actorUserId: auth.user.id,
      templateId,
      name: body.name,
      description: body.description,
      scheduleDefaults:
        body.scheduleDefaults === undefined
          ? undefined
          : (body.scheduleDefaults as Prisma.InputJsonValue),
      assertLineAccess: (line) => assertLineScope(req, line)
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

    await deletePlannerTemplate({
      actorUserId: auth.user.id,
      templateId,
      assertLineAccess: (line) => assertLineScope(req, line)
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

    const updated = await updateDispatchSchedule({
      actorUserId: auth.user.id,
      workOrderId,
      machineId: body.machineId,
      scheduledStartAt: body.scheduledStartAt,
      priority: body.priority,
      plannedDurationMinutes: body.plannedDurationMinutes,
      dueAt: body.dueAt,
      schedulerNote: body.schedulerNote,
      assertLineAccess: (line) => assertLineScope(req, line),
      assertMachineLine: assertMachineMatchesLine,
      assertPlanningLockouts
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

    const result = await dispatchBulkSchedule({
      actorUserId: auth.user.id,
      line: body.line,
      dryRun: body.dryRun,
      items: body.items,
      assertMachineLine: assertMachineMatchesLine,
      assertPlanningLockouts
    });

    res.status(200).json({
      line: result.line,
      dryRun: result.dryRun,
      summary: result.summary,
      results: result.results.map((item) => ({
        ...item,
        workOrder: item.workOrder ? mapWorkOrder(item.workOrder) : undefined
      }))
    });
  } catch (error) {
    next(error);
  }
});
