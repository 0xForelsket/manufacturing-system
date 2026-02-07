import { Router } from "express";
import { assertLineScope, requireAuthContext } from "../../auth/permissions.js";
import { requirePermission } from "../../middleware/rbac.js";
import {
  closeDowntimeEvent,
  createDowntimeEvent,
  createNonconformance,
  createQualityCheck,
  getOeeSummary,
  listNonconformances,
  listQualityChecks,
  updateNonconformanceStatus
} from "../../services/mes/quality-service.js";
import {
  assertMachineMatchesLine,
  downtimeCloseBodySchema,
  downtimeCloseParamsSchema,
  downtimeCreateBodySchema,
  nonconformanceCreateBodySchema,
  nonconformanceListQuerySchema,
  nonconformanceParamsSchema,
  nonconformanceStatusBodySchema,
  oeeQuerySchema,
  qualityCheckCreateBodySchema,
  qualityCheckListQuerySchema
} from "./schemas.js";

export const qualityRoutes = Router();

qualityRoutes.post("/mes/downtime-events", requirePermission("mes:execute"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = downtimeCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    if (body.machineId) {
      await assertMachineMatchesLine(body.machineId, body.line);
    }

    const created = await createDowntimeEvent({
      actorUserId: auth.user.id,
      line: body.line,
      machineId: body.machineId,
      workOrderId: body.workOrderId,
      reasonCode: body.reasonCode,
      comment: body.comment,
      startedAt: body.startedAt,
      endedAt: body.endedAt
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

qualityRoutes.patch("/mes/downtime-events/:eventId/close", requirePermission("mes:execute"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { eventId } = downtimeCloseParamsSchema.parse(req.params);
    const body = downtimeCloseBodySchema.parse(req.body);

    const { updated } = await closeDowntimeEvent({
      actorUserId: auth.user.id,
      eventId,
      endedAt: body.endedAt,
      comment: body.comment,
      assertLineAccess: (line) => assertLineScope(req, line)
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

qualityRoutes.get("/mes/oee/summary", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = oeeQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    if (query.machineId) {
      await assertMachineMatchesLine(query.machineId, query.line);
    }

    const summary = await getOeeSummary({
      line: query.line,
      machineId: query.machineId,
      windowMinutes: query.windowMinutes
    });

    res.status(200).json(summary);
  } catch (error) {
    next(error);
  }
});

qualityRoutes.post("/mes/quality-checks", requirePermission("mes:execute"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = qualityCheckCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    if (body.machineId) {
      await assertMachineMatchesLine(body.machineId, body.line);
    }

    const created = await createQualityCheck({
      actorUserId: auth.user.id,
      line: body.line,
      machineId: body.machineId,
      workOrderId: body.workOrderId,
      checkpoint: body.checkpoint,
      result: body.result,
      measuredValue: body.measuredValue,
      measuredUnit: body.measuredUnit,
      note: body.note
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

qualityRoutes.get("/mes/quality-checks", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = qualityCheckListQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    if (query.machineId) {
      await assertMachineMatchesLine(query.machineId, query.line);
    }

    const items = await listQualityChecks({
      line: query.line,
      machineId: query.machineId,
      workOrderId: query.workOrderId,
      result: query.result,
      limit: query.limit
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

qualityRoutes.post("/mes/nonconformances", requirePermission("mes:execute"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = nonconformanceCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    if (body.machineId) {
      await assertMachineMatchesLine(body.machineId, body.line);
    }

    const created = await createNonconformance({
      actorUserId: auth.user.id,
      line: body.line,
      machineId: body.machineId,
      workOrderId: body.workOrderId,
      lotId: body.lotId,
      category: body.category,
      severity: body.severity,
      description: body.description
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

qualityRoutes.get("/mes/nonconformances", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = nonconformanceListQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    if (query.machineId) {
      await assertMachineMatchesLine(query.machineId, query.line);
    }

    const items = await listNonconformances({
      line: query.line,
      status: query.status,
      machineId: query.machineId,
      workOrderId: query.workOrderId,
      lotId: query.lotId,
      limit: query.limit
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

qualityRoutes.patch("/mes/nonconformances/:nonconformanceId/status", requirePermission("mes:manage"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { nonconformanceId } = nonconformanceParamsSchema.parse(req.params);
    const body = nonconformanceStatusBodySchema.parse(req.body);

    const { updated } = await updateNonconformanceStatus({
      actorUserId: auth.user.id,
      nonconformanceId,
      status: body.status,
      disposition: body.disposition,
      assertLineAccess: (line) => assertLineScope(req, line)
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
