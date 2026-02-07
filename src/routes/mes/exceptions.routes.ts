import { Router } from "express";
import { assertLineScope, requireAuthContext } from "../../auth/permissions.js";
import { decodeCursorToken } from "../../lib/cursor.js";
import { AppError } from "../../lib/errors.js";
import { requirePermission } from "../../middleware/rbac.js";
import {
  acknowledgeMesException,
  bulkAcknowledgeMesExceptions,
  bulkResolveMesExceptions,
  createMesException,
  getExceptionEscalationPolicy,
  listExceptionEscalationEvents,
  listMesExceptions,
  type MesExceptionBulkMutationResult,
  resolveMesException,
  snoozeMesException,
  upsertExceptionEscalationPolicy,
  updateMesExceptionOwner
} from "../../services/mes/exception-service.js";
import {
  assertMachineMatchesLine,
  buildDefaultEscalationPolicy,
  exceptionEscalationListQuerySchema,
  exceptionEscalationPolicyQuerySchema,
  exceptionEscalationPolicyUpsertBodySchema,
  isUserEligibleForLine,
  mesExceptionAcknowledgeBodySchema,
  mesExceptionBulkAcknowledgeBodySchema,
  mesExceptionBulkResolveBodySchema,
  mesExceptionCreateBodySchema,
  mesExceptionCursorSchema,
  mesExceptionListQuerySchema,
  mesExceptionOwnerBodySchema,
  mesExceptionParamsSchema,
  mesExceptionResolveBodySchema,
  mesExceptionSnoozeBodySchema,
  resolveSnoozeUntilFromNextShift
} from "./schemas.js";
import {
  mapExceptionEscalationEvent,
  mapExceptionEscalationPolicy,
  mapMesException
} from "./mappers.js";

export const exceptionsRoutes = Router();
const mesRouter = exceptionsRoutes;

function mapBulkExceptionResults(results: MesExceptionBulkMutationResult[]) {
  return results.map((item) => {
    if (!item.success) {
      return item;
    }

    return {
      exceptionId: item.exceptionId,
      success: true as const,
      exception: mapMesException(item.exception)
    };
  });
}

mesRouter.post("/mes/exceptions", requirePermission("mes:execute"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = mesExceptionCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    const created = await createMesException({
      actorUserId: auth.user.id,
      line: body.line,
      machineId: body.machineId,
      workOrderId: body.workOrderId,
      type: body.type,
      severity: body.severity,
      title: body.title,
      description: body.description,
      assertMachineLine: assertMachineMatchesLine
    });

    res.status(201).json(mapMesException(created));
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/exceptions", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = mesExceptionListQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    if (query.cursor && query.sort !== "createdAt") {
      throw new AppError(400, "CURSOR_SORT_NOT_SUPPORTED", "Cursor pagination is only supported when sort=createdAt");
    }

    const cursor = query.cursor
      ? decodeCursorToken(query.cursor, mesExceptionCursorSchema)
      : null;

    const listed = await listMesExceptions({
      line: query.line,
      status: query.status,
      machineId: query.machineId,
      workOrderId: query.workOrderId,
      ownerUserId: query.ownerUserId,
      includeSnoozed: query.includeSnoozed,
      search: query.search,
      sort: query.sort,
      limit: query.limit,
      cursor,
      assertMachineLine: assertMachineMatchesLine
    });

    res.status(200).json({
      items: listed.items.map(mapMesException),
      page: listed.page
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.patch("/mes/exceptions/:exceptionId/acknowledge", requirePermission("mes:execute"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { exceptionId } = mesExceptionParamsSchema.parse(req.params);
    const body = mesExceptionAcknowledgeBodySchema.parse(req.body);

    const updated = await acknowledgeMesException({
      actorUserId: auth.user.id,
      exceptionId,
      acknowledgementNote: body.acknowledgementNote,
      assertLineAccess: (line) => assertLineScope(req, line)
    });

    res.status(200).json(mapMesException(updated));
  } catch (error) {
    next(error);
  }
});

mesRouter.patch("/mes/exceptions/:exceptionId/resolve", requirePermission("mes:manage"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { exceptionId } = mesExceptionParamsSchema.parse(req.params);
    const body = mesExceptionResolveBodySchema.parse(req.body);

    const updated = await resolveMesException({
      actorUserId: auth.user.id,
      exceptionId,
      resolutionNote: body.resolutionNote,
      assertLineAccess: (line) => assertLineScope(req, line)
    });

    res.status(200).json(mapMesException(updated));
  } catch (error) {
    next(error);
  }
});

mesRouter.patch("/mes/exceptions/:exceptionId/owner", requirePermission("mes:manage"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { exceptionId } = mesExceptionParamsSchema.parse(req.params);
    const body = mesExceptionOwnerBodySchema.parse(req.body);

    const updated = await updateMesExceptionOwner({
      actorUserId: auth.user.id,
      exceptionId,
      ownerUserId: body.ownerUserId,
      assertLineAccess: (line) => assertLineScope(req, line),
      isUserEligibleForLine
    });

    res.status(200).json(mapMesException(updated));
  } catch (error) {
    next(error);
  }
});

mesRouter.patch("/mes/exceptions/:exceptionId/snooze", requirePermission("mes:execute"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { exceptionId } = mesExceptionParamsSchema.parse(req.params);
    const body = mesExceptionSnoozeBodySchema.parse(req.body);

    const updated = await snoozeMesException({
      actorUserId: auth.user.id,
      exceptionId,
      snoozedUntil: body.snoozedUntil,
      snoozeReason: body.snoozeReason,
      toNextShift: body.toNextShift,
      clear: body.clear,
      assertLineAccess: (line) => assertLineScope(req, line),
      resolveSnoozeUntilFromNextShift
    });

    res.status(200).json(mapMesException(updated));
  } catch (error) {
    next(error);
  }
});

mesRouter.post("/mes/exceptions/bulk/acknowledge", requirePermission("mes:execute"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = mesExceptionBulkAcknowledgeBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    const outcome = await bulkAcknowledgeMesExceptions({
      actorUserId: auth.user.id,
      line: body.line,
      exceptionIds: body.exceptionIds,
      acknowledgementNote: body.acknowledgementNote
    });

    res.status(200).json({
      line: outcome.line,
      summary: outcome.summary,
      results: mapBulkExceptionResults(outcome.results)
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.post("/mes/exceptions/bulk/resolve", requirePermission("mes:manage"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = mesExceptionBulkResolveBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    const outcome = await bulkResolveMesExceptions({
      actorUserId: auth.user.id,
      line: body.line,
      exceptionIds: body.exceptionIds,
      resolutionNote: body.resolutionNote
    });

    res.status(200).json({
      line: outcome.line,
      summary: outcome.summary,
      results: mapBulkExceptionResults(outcome.results)
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/exception-escalation-policy", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = exceptionEscalationPolicyQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    const policy = await getExceptionEscalationPolicy({
      line: query.line
    });

    if (!policy) {
      res.status(200).json(buildDefaultEscalationPolicy(query.line));
      return;
    }

    res.status(200).json(mapExceptionEscalationPolicy(policy));
  } catch (error) {
    next(error);
  }
});

mesRouter.put("/mes/exception-escalation-policy", requirePermission("mes:manage"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = exceptionEscalationPolicyUpsertBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    const updated = await upsertExceptionEscalationPolicy({
      actorUserId: auth.user.id,
      line: body.line,
      acknowledgeWithinMinutes: body.acknowledgeWithinMinutes,
      resolveWithinMinutes: body.resolveWithinMinutes,
      escalationIntervalMinutes: body.escalationIntervalMinutes,
      escalationRoles: body.escalationRoles,
      active: body.active
    });

    res.status(200).json(mapExceptionEscalationPolicy(updated));
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/exceptions/escalations", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = exceptionEscalationListQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    const items = await listExceptionEscalationEvents({
      line: query.line,
      exceptionId: query.exceptionId,
      limit: query.limit
    });

    res.status(200).json({
      items: items.map(mapExceptionEscalationEvent)
    });
  } catch (error) {
    next(error);
  }
});
