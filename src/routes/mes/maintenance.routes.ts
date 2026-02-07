import { Router } from "express";
import { assertLineScope, requireAuthContext } from "../../auth/permissions.js";
import { requirePermission } from "../../middleware/rbac.js";
import {
  completeChangeoverRun,
  createChangeoverRun,
  createChangeoverStandard,
  createMaintenanceWindow,
  createPmTask,
  listChangeoverRuns,
  listChangeoverStandards,
  listMaintenanceWindows,
  listPmTasks,
  startChangeoverRun,
  updateChangeoverStandard,
  updateMaintenanceWindowStatus,
  updatePmTaskStatus
} from "../../services/mes/maintenance-service.js";
import {
  assertMachineMatchesLine,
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
  pmTaskCreateBodySchema,
  pmTaskListQuerySchema,
  pmTaskParamsSchema,
  pmTaskStatusBodySchema
} from "./schemas.js";
import {
  mapChangeoverRun,
  mapChangeoverStandard,
  mapMaintenanceWindow,
  mapPmTask
} from "./mappers.js";

export const maintenanceRoutes = Router();

maintenanceRoutes.post("/mes/changeover-standards", requirePermission("mes:plan"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = changeoverStandardCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    if (body.machineId) {
      await assertMachineMatchesLine(body.machineId, body.line);
    }

    const created = await createChangeoverStandard({
      actorUserId: auth.user.id,
      line: body.line,
      machineId: body.machineId,
      name: body.name,
      description: body.description,
      expectedMinutes: body.expectedMinutes,
      steps: body.steps
    });

    res.status(201).json(mapChangeoverStandard(created));
  } catch (error) {
    next(error);
  }
});

maintenanceRoutes.get("/mes/changeover-standards", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = changeoverStandardListQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    if (query.machineId) {
      await assertMachineMatchesLine(query.machineId, query.line);
    }

    const items = await listChangeoverStandards({
      line: query.line,
      machineId: query.machineId,
      active: query.active,
      limit: query.limit
    });

    res.status(200).json({
      items: items.map(mapChangeoverStandard)
    });
  } catch (error) {
    next(error);
  }
});

maintenanceRoutes.patch("/mes/changeover-standards/:standardId", requirePermission("mes:plan"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { standardId } = changeoverStandardParamsSchema.parse(req.params);
    const body = changeoverStandardUpdateBodySchema.parse(req.body);

    const updated = await updateChangeoverStandard({
      actorUserId: auth.user.id,
      standardId,
      name: body.name,
      description: body.description,
      expectedMinutes: body.expectedMinutes,
      steps: body.steps,
      active: body.active,
      assertLineAccess: (line) => assertLineScope(req, line)
    });

    res.status(200).json(mapChangeoverStandard(updated));
  } catch (error) {
    next(error);
  }
});

maintenanceRoutes.post("/mes/changeover-runs", requirePermission("mes:plan"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = changeoverRunCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    if (body.machineId) {
      await assertMachineMatchesLine(body.machineId, body.line);
    }

    const { created } = await createChangeoverRun({
      actorUserId: auth.user.id,
      line: body.line,
      machineId: body.machineId,
      workOrderId: body.workOrderId,
      standardId: body.standardId,
      plannedStartAt: body.plannedStartAt,
      expectedMinutes: body.expectedMinutes,
      note: body.note,
      assertMachineLine: assertMachineMatchesLine
    });

    res.status(201).json(mapChangeoverRun(created));
  } catch (error) {
    next(error);
  }
});

maintenanceRoutes.get("/mes/changeover-runs", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = changeoverRunListQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    if (query.machineId) {
      await assertMachineMatchesLine(query.machineId, query.line);
    }

    const result = await listChangeoverRuns({
      line: query.line,
      status: query.status,
      machineId: query.machineId,
      workOrderId: query.workOrderId,
      limit: query.limit
    });

    res.status(200).json({
      summary: result.summary,
      items: result.items.map(mapChangeoverRun)
    });
  } catch (error) {
    next(error);
  }
});

maintenanceRoutes.patch("/mes/changeover-runs/:runId/start", requirePermission("mes:execute"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { runId } = changeoverRunParamsSchema.parse(req.params);
    const body = changeoverRunStartBodySchema.parse(req.body);

    const updated = await startChangeoverRun({
      actorUserId: auth.user.id,
      runId,
      startedAt: body.startedAt,
      note: body.note,
      assertLineAccess: (line) => assertLineScope(req, line)
    });

    res.status(200).json(mapChangeoverRun(updated));
  } catch (error) {
    next(error);
  }
});

maintenanceRoutes.patch("/mes/changeover-runs/:runId/complete", requirePermission("mes:execute"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { runId } = changeoverRunParamsSchema.parse(req.params);
    const body = changeoverRunCompleteBodySchema.parse(req.body);

    const updated = await completeChangeoverRun({
      actorUserId: auth.user.id,
      runId,
      endedAt: body.endedAt,
      note: body.note,
      assertLineAccess: (line) => assertLineScope(req, line)
    });

    res.status(200).json(mapChangeoverRun(updated));
  } catch (error) {
    next(error);
  }
});

maintenanceRoutes.post("/mes/maintenance-windows", requirePermission("mes:plan"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = maintenanceWindowCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    if (body.machineId) {
      await assertMachineMatchesLine(body.machineId, body.line);
    }

    const created = await createMaintenanceWindow({
      actorUserId: auth.user.id,
      line: body.line,
      machineId: body.machineId,
      title: body.title,
      reason: body.reason,
      startsAt: body.startsAt,
      endsAt: body.endsAt
    });

    res.status(201).json(mapMaintenanceWindow(created));
  } catch (error) {
    next(error);
  }
});

maintenanceRoutes.get("/mes/maintenance-windows", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = maintenanceWindowListQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    if (query.machineId) {
      await assertMachineMatchesLine(query.machineId, query.line);
    }

    const items = await listMaintenanceWindows({
      line: query.line,
      machineId: query.machineId,
      status: query.status,
      includePast: query.includePast,
      limit: query.limit
    });

    res.status(200).json({
      items: items.map(mapMaintenanceWindow)
    });
  } catch (error) {
    next(error);
  }
});

maintenanceRoutes.patch("/mes/maintenance-windows/:windowId/status", requirePermission("mes:plan"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { windowId } = maintenanceWindowParamsSchema.parse(req.params);
    const body = maintenanceWindowStatusBodySchema.parse(req.body);

    const updated = await updateMaintenanceWindowStatus({
      actorUserId: auth.user.id,
      windowId,
      status: body.status,
      closureNote: body.closureNote,
      assertLineAccess: (line) => assertLineScope(req, line)
    });

    res.status(200).json(mapMaintenanceWindow(updated));
  } catch (error) {
    next(error);
  }
});

maintenanceRoutes.post("/mes/pm-tasks", requirePermission("mes:manage"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = pmTaskCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    if (body.machineId) {
      await assertMachineMatchesLine(body.machineId, body.line);
    }

    const created = await createPmTask({
      actorUserId: auth.user.id,
      line: body.line,
      machineId: body.machineId,
      title: body.title,
      description: body.description,
      dueAt: body.dueAt,
      lockPlanning: body.lockPlanning
    });

    res.status(201).json(mapPmTask(created));
  } catch (error) {
    next(error);
  }
});

maintenanceRoutes.get("/mes/pm-tasks", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = pmTaskListQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    if (query.machineId) {
      await assertMachineMatchesLine(query.machineId, query.line);
    }

    const items = await listPmTasks({
      line: query.line,
      machineId: query.machineId,
      status: query.status,
      lockPlanning: query.lockPlanning,
      limit: query.limit
    });

    res.status(200).json({
      items: items.map(mapPmTask)
    });
  } catch (error) {
    next(error);
  }
});

maintenanceRoutes.patch("/mes/pm-tasks/:taskId/status", requirePermission("mes:manage"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { taskId } = pmTaskParamsSchema.parse(req.params);
    const body = pmTaskStatusBodySchema.parse(req.body);

    const updated = await updatePmTaskStatus({
      actorUserId: auth.user.id,
      taskId,
      status: body.status,
      lockPlanning: body.lockPlanning,
      resolutionNote: body.resolutionNote,
      assertLineAccess: (line) => assertLineScope(req, line)
    });

    res.status(200).json(mapPmTask(updated));
  } catch (error) {
    next(error);
  }
});
