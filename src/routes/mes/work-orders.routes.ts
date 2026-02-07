import { Prisma } from "@prisma/client";
import { Router } from "express";
import { assertLineScope, requireAuthContext } from "../../auth/permissions.js";
import { decodeCursorToken, encodeCursorToken } from "../../lib/cursor.js";
import { AppError } from "../../lib/errors.js";
import { requirePermission } from "../../middleware/rbac.js";
import {
  createWorkOrder,
  getWorkOrderDetails,
  listWorkOrders,
  recordProductionEvent,
  updateWorkOrderOperation,
  updateWorkOrderStatus
} from "../../services/mes/work-order-service.js";
import {
  operationParamsSchema,
  operationStatusBodySchema,
  productionEventBodySchema,
  workOrderCreateBodySchema,
  workOrderListCursorSchema,
  workOrderListQuerySchema,
  workOrderParamsSchema,
  workOrderStatusBodySchema
} from "./schemas.js";
import { mapWorkOrder } from "./mappers.js";

export const workOrdersRoutes = Router();

workOrdersRoutes.post("/mes/work-orders", requirePermission("mes:plan"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = workOrderCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    const created = await createWorkOrder({
      actorUserId: auth.user.id,
      line: body.line,
      machineId: body.machineId,
      orderCode: body.orderCode,
      partNumber: body.partNumber,
      description: body.description,
      targetQuantity: body.targetQuantity,
      priority: body.priority,
      plannedDurationMinutes: body.plannedDurationMinutes,
      scheduledStartAt: body.scheduledStartAt,
      dueAt: body.dueAt,
      schedulerNote: body.schedulerNote,
      operations: body.operations
    });

    res.status(201).json(mapWorkOrder(created));
  } catch (error) {
    next(error);
  }
});

workOrdersRoutes.get("/mes/work-orders", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = workOrderListQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    const cursor = query.cursor
      ? decodeCursorToken(query.cursor, workOrderListCursorSchema)
      : null;

    const page = await listWorkOrders({
      line: query.line,
      machineId: query.machineId,
      status: query.status,
      limit: query.limit,
      cursorWorkOrderId: cursor?.workOrderId
    });

    res.status(200).json({
      items: page.items.map(mapWorkOrder),
      page: {
        hasMore: page.hasMore,
        nextCursor: page.nextCursorWorkOrderId
          ? encodeCursorToken({
            workOrderId: page.nextCursorWorkOrderId
          })
          : null
      }
    });
  } catch (error) {
    next(error);
  }
});

workOrdersRoutes.get("/mes/work-orders/:workOrderId", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const { workOrderId } = workOrderParamsSchema.parse(req.params);

    const workOrder = await getWorkOrderDetails(workOrderId);

    if (!workOrder) {
      throw new AppError(404, "WORK_ORDER_NOT_FOUND", `Work order ${workOrderId} not found`);
    }

    assertLineScope(req, workOrder.line);

    res.status(200).json({
      ...mapWorkOrder(workOrder),
      productionEvents: workOrder.productionEvents.map((event) => ({
        eventId: event.id,
        type: event.type,
        quantity: event.quantity,
        note: event.note,
        metadata: event.metadata,
        occurredAt: event.occurredAt,
        machineId: event.machineId,
        actor: event.actor
      })),
      consumedLots: workOrder.lotConsumptions.map((consumption) => ({
        consumptionId: consumption.id,
        quantity: consumption.quantity,
        consumedAt: consumption.consumedAt,
        lot: consumption.lot,
        actor: consumption.actor
      }))
    });
  } catch (error) {
    next(error);
  }
});

workOrdersRoutes.patch("/mes/work-orders/:workOrderId/status", requirePermission("mes:execute"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { workOrderId } = workOrderParamsSchema.parse(req.params);
    const body = workOrderStatusBodySchema.parse(req.body);

    const updated = await updateWorkOrderStatus({
      actorUserId: auth.user.id,
      ipAddress: req.ip ?? "unknown",
      workOrderId,
      status: body.status,
      reason: body.reason,
      credential: body.credential,
      method: body.method,
      deviceId: body.deviceId,
      assertLineAccess: (line) => {
        assertLineScope(req, line);
      }
    });

    res.status(200).json(mapWorkOrder(updated));
  } catch (error) {
    next(error);
  }
});

workOrdersRoutes.patch(
  "/mes/work-orders/:workOrderId/operations/:operationId",
  requirePermission("mes:execute"),
  async (req, res, next) => {
    try {
      const auth = requireAuthContext(req);
      const { workOrderId, operationId } = operationParamsSchema.parse(req.params);
      const body = operationStatusBodySchema.parse(req.body);

      const { updated } = await updateWorkOrderOperation({
        actorUserId: auth.user.id,
        workOrderId,
        operationId,
        status: body.status,
        assignedUserId: body.assignedUserId,
        assertLineAccess: (line) => {
          assertLineScope(req, line);
        }
      });

      res.status(200).json({
        operationId: updated.id,
        workOrderId: updated.workOrderId,
        sequence: updated.sequence,
        code: updated.code,
        name: updated.name,
        status: updated.status,
        assignedUser: updated.assignedUser,
        startedAt: updated.startedAt,
        completedAt: updated.completedAt,
        createdAt: updated.createdAt,
        updatedAt: updated.updatedAt
      });
    } catch (error) {
      next(error);
    }
  }
);

workOrdersRoutes.post("/mes/work-orders/:workOrderId/events", requirePermission("mes:execute"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { workOrderId } = workOrderParamsSchema.parse(req.params);
    const body = productionEventBodySchema.parse(req.body);

    const updated = await recordProductionEvent({
      actorUserId: auth.user.id,
      workOrderId,
      type: body.type,
      quantity: body.quantity,
      note: body.note,
      metadata: body.metadata as Prisma.InputJsonValue | undefined,
      occurredAt: body.occurredAt,
      machineId: body.machineId,
      assertLineAccess: (line) => {
        assertLineScope(req, line);
      }
    });

    res.status(201).json({
      event: {
        eventId: updated.event.id,
        workOrderId: updated.event.workOrderId,
        line: updated.event.line,
        machineId: updated.event.machineId,
        actorUserId: updated.event.actorUserId,
        type: updated.event.type,
        quantity: updated.event.quantity,
        note: updated.event.note,
        metadata: updated.event.metadata,
        occurredAt: updated.event.occurredAt,
        createdAt: updated.event.createdAt
      },
      workOrder: mapWorkOrder(updated.order)
    });
  } catch (error) {
    next(error);
  }
});
