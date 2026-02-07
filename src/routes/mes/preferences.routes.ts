import { Router } from "express";
import { assertLineScope, hasPermission, requireAuthContext } from "../../auth/permissions.js";
import { requirePermission } from "../../middleware/rbac.js";
import {
  getMyWork,
  getUserPreference,
  upsertUserPreference
} from "../../services/mes/preferences-service.js";
import {
  mesMyWorkQuerySchema,
  mesPreferenceQuerySchema,
  mesPreferenceUpsertBodySchema
} from "./schemas.js";
import {
  mapMesException,
  mapShiftHandover,
  mapUserPreference,
  normalizePreferencePayload
} from "./mappers.js";

export const preferencesRoutes = Router();

preferencesRoutes.get("/mes/preferences", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const query = mesPreferenceQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    const preference = await getUserPreference({
      userId: auth.user.id,
      line: query.line,
      namespace: query.namespace
    });

    res.status(200).json({
      line: query.line,
      namespace: query.namespace,
      preference: preference ? mapUserPreference(preference) : null,
      payload: preference?.payload ?? null
    });
  } catch (error) {
    next(error);
  }
});

preferencesRoutes.put("/mes/preferences", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = mesPreferenceUpsertBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    const updated = await upsertUserPreference({
      actorUserId: auth.user.id,
      line: body.line,
      namespace: body.namespace,
      payload: normalizePreferencePayload(body.namespace, body.payload)
    });

    res.status(200).json(mapUserPreference(updated));
  } catch (error) {
    next(error);
  }
});

preferencesRoutes.get("/mes/my-work", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const query = mesMyWorkQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    const myWork = await getMyWork({
      userId: auth.user.id,
      line: query.line,
      dueWindowDays: query.dueWindowDays,
      canManage: hasPermission(auth, "mes:manage")
    });

    res.status(200).json({
      line: query.line,
      generatedAt: myWork.generatedAt,
      dueWindowDays: query.dueWindowDays,
      summary: {
        exceptions: myWork.exceptions.length,
        retrainingDueSoon: myWork.assignments.length,
        assignedOperations: myWork.operations.length,
        pendingHandovers: myWork.handovers.length
      },
      exceptions: myWork.exceptions.map(mapMesException),
      retrainingDueSoon: myWork.assignments.map((assignment) => ({
        assignmentId: assignment.id,
        skillId: assignment.skill.id,
        skillKey: assignment.skill.key,
        skillName: assignment.skill.name,
        status: assignment.status,
        dueAt: assignment.dueAt,
        updatedAt: assignment.updatedAt
      })),
      assignedOperations: myWork.operations.map((operation) => ({
        operationId: operation.id,
        status: operation.status,
        sequence: operation.sequence,
        code: operation.code,
        name: operation.name,
        workOrder: {
          workOrderId: operation.workOrder.id,
          orderCode: operation.workOrder.orderCode,
          partNumber: operation.workOrder.partNumber,
          status: operation.workOrder.status,
          scheduledStartAt: operation.workOrder.scheduledStartAt,
          dueAt: operation.workOrder.dueAt
        }
      })),
      pendingHandovers: myWork.handovers.map(mapShiftHandover)
    });
  } catch (error) {
    next(error);
  }
});
