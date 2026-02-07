import {
  Prisma,
  ProductionEventType,
  SignatureMeaning,
  SignatureMethod,
  WorkOrderOperationStatus,
  WorkOrderStatus
} from "@prisma/client";
import { Router } from "express";
import { assertLineScope, requireAuthContext } from "../../auth/permissions.js";
import { verifySecret } from "../../auth/secret.js";
import { decodeCursorToken, encodeCursorToken } from "../../lib/cursor.js";
import { AppError } from "../../lib/errors.js";
import { sha256 } from "../../lib/hash.js";
import { prisma } from "../../lib/prisma.js";
import { requirePermission } from "../../middleware/rbac.js";
import { createAuditEvent } from "../../services/audit-service.js";
import { workOrderBaseInclude } from "../../services/includes.js";
import { buildWorkOrderListWhere } from "../../services/mes/work-order-service.js";
import {
  assertMachineMatchesLine,
  assertPlanningLockouts,
  canTransitionStatus,
  deriveScheduledEndAt,
  isUserEligibleForLine,
  operationParamsSchema,
  operationStatusBodySchema,
  productionEventBodySchema,
  validOperationTransitions,
  validWorkOrderTransitions,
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

    if (body.machineId) {
      await assertMachineMatchesLine(body.machineId, body.line);
    }

    const sequences = new Set<number>();
    for (const operation of body.operations) {
      if (sequences.has(operation.sequence)) {
        throw new AppError(409, "DUPLICATE_OPERATION_SEQUENCE", `Duplicate operation sequence ${operation.sequence}`);
      }
      sequences.add(operation.sequence);

      if (operation.assignedUserId) {
        const eligible = await isUserEligibleForLine(operation.assignedUserId, body.line);
        if (!eligible) {
          throw new AppError(409, "ASSIGNEE_OUT_OF_SCOPE", `User ${operation.assignedUserId} does not have access to ${body.line}`);
        }
      }
    }

    await assertPlanningLockouts({
      line: body.line,
      machineId: body.machineId ?? null,
      scheduledStartAt: body.scheduledStartAt ?? null,
      scheduledEndAt: deriveScheduledEndAt(body.scheduledStartAt, body.plannedDurationMinutes)
    });

    const created = await prisma.$transaction(async (tx) => {
      const workOrder = await tx.workOrder.create({
        data: {
          line: body.line,
          machineId: body.machineId,
          orderCode: body.orderCode.trim(),
          partNumber: body.partNumber.trim(),
          description: body.description?.trim(),
          targetQuantity: body.targetQuantity,
          priority: body.priority,
          plannedDurationMinutes: body.plannedDurationMinutes,
          scheduledStartAt: body.scheduledStartAt,
          scheduledEndAt: deriveScheduledEndAt(body.scheduledStartAt, body.plannedDurationMinutes),
          dueAt: body.dueAt,
          schedulerNote: body.schedulerNote?.trim() || null,
          createdByUserId: auth.user.id,
          operations: {
            create: body.operations.map((operation) => ({
              sequence: operation.sequence,
              code: operation.code.trim(),
              name: operation.name.trim(),
              assignedUserId: operation.assignedUserId
            }))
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
        action: "mes.work_order_created",
        entityType: "work_order",
        entityId: workOrder.id,
        metadata: {
          line: workOrder.line,
          machineId: workOrder.machineId,
          orderCode: workOrder.orderCode,
          targetQuantity: workOrder.targetQuantity,
          priority: workOrder.priority,
          plannedDurationMinutes: workOrder.plannedDurationMinutes,
          dueAt: workOrder.dueAt,
          operationCount: workOrder.operations.length
        }
      });

      return workOrder;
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

    if (query.machineId) {
      await assertMachineMatchesLine(query.machineId, query.line);
    }

    if (cursor) {
      const cursorOrder = await prisma.workOrder.findUnique({
        where: {
          id: cursor.workOrderId
        },
        select: {
          id: true,
          line: true
        }
      });
      if (!cursorOrder || cursorOrder.line !== query.line) {
        throw new AppError(400, "INVALID_CURSOR", "Cursor is invalid");
      }
    }

    const take = query.limit + 1;

    const items = await prisma.workOrder.findMany({
      where: buildWorkOrderListWhere({
        line: query.line,
        machineId: query.machineId,
        status: query.status
      }),
      orderBy: [
        { status: "asc" },
        { priority: "desc" },
        { dueAt: "asc" },
        { scheduledStartAt: "asc" },
        { createdAt: "desc" },
        { id: "desc" }
      ],
      take,
      ...(cursor
        ? {
          cursor: {
            id: cursor.workOrderId
          },
          skip: 1
        }
        : {}),
      include: workOrderBaseInclude
    });

    const hasMore = items.length > query.limit;
    const sliced = hasMore ? items.slice(0, query.limit) : items;
    const last = sliced[sliced.length - 1];
    const nextCursor = hasMore && last
      ? encodeCursorToken({
        workOrderId: last.id
      })
      : null;

    res.status(200).json({
      items: sliced.map(mapWorkOrder),
      page: {
        hasMore,
        nextCursor
      }
    });
  } catch (error) {
    next(error);
  }
});

workOrdersRoutes.get("/mes/work-orders/:workOrderId", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const { workOrderId } = workOrderParamsSchema.parse(req.params);

    const workOrder = await prisma.workOrder.findUnique({
      where: { id: workOrderId },
      include: {
        ...workOrderBaseInclude,
        productionEvents: {
          orderBy: { occurredAt: "desc" },
          take: 50,
          include: {
            actor: {
              select: {
                id: true,
                displayName: true,
                email: true
              }
            }
          }
        },
        lotConsumptions: {
          orderBy: { consumedAt: "desc" },
          include: {
            lot: {
              select: {
                id: true,
                lotCode: true,
                partNumber: true
              }
            },
            actor: {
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

    const [workOrder, currentUser] = await Promise.all([
      prisma.workOrder.findUnique({
        where: { id: workOrderId },
        include: workOrderBaseInclude
      }),
      prisma.user.findUnique({
        where: { id: auth.user.id },
        select: {
          authSecret: true
        }
      })
    ]);

    if (!workOrder) {
      throw new AppError(404, "WORK_ORDER_NOT_FOUND", `Work order ${workOrderId} not found`);
    }

    if (!currentUser) {
      throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    }

    assertLineScope(req, workOrder.line);

    if (!canTransitionStatus(workOrder.status, body.status, validWorkOrderTransitions)) {
      throw new AppError(409, "INVALID_WORK_ORDER_STATUS_TRANSITION", `Cannot transition ${workOrder.status} -> ${body.status}`);
    }

    if ((body.status === WorkOrderStatus.completed || body.status === WorkOrderStatus.cancelled) && workOrder.status !== body.status) {
      if (!body.credential) {
        throw new AppError(422, "MES_SIGNATURE_REQUIRED", "Credential is required to complete or cancel a work order");
      }

      const validCredential = await verifySecret(body.credential, currentUser.authSecret);
      if (!validCredential) {
        throw new AppError(401, "REAUTH_FAILED", "Signature re-authentication failed");
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.workOrder.update({
        where: { id: workOrderId },
        data: {
          status: body.status,
          startedAt:
            body.status === WorkOrderStatus.in_progress && !workOrder.startedAt
              ? new Date()
              : workOrder.startedAt,
          startedByUserId:
            body.status === WorkOrderStatus.in_progress && !workOrder.startedByUserId
              ? auth.user.id
              : workOrder.startedByUserId,
          completedAt:
            body.status === WorkOrderStatus.completed || body.status === WorkOrderStatus.cancelled
              ? new Date()
              : workOrder.completedAt,
          completedByUserId:
            body.status === WorkOrderStatus.completed || body.status === WorkOrderStatus.cancelled
              ? auth.user.id
              : workOrder.completedByUserId
        },
        include: workOrderBaseInclude
      });

      if ((body.status === WorkOrderStatus.completed || body.status === WorkOrderStatus.cancelled) && workOrder.status !== body.status) {
        const contentHash = sha256(JSON.stringify({
          workOrderId: next.id,
          status: next.status,
          targetQuantity: next.targetQuantity,
          producedQuantity: next.producedQuantity,
          scrapQuantity: next.scrapQuantity
        }));

        await tx.eSignature.create({
          data: {
            userId: auth.user.id,
            documentType: "work_order",
            documentId: next.id,
            documentVersion: 1,
            meaning: body.status === WorkOrderStatus.completed ? SignatureMeaning.COMPLETED_BY : SignatureMeaning.APPROVER,
            method: body.method ?? SignatureMethod.pin,
            ipAddress: req.ip ?? "unknown",
            deviceId: body.deviceId ?? "mes-console",
            contentHash,
            metadata: {
              orderCode: next.orderCode,
              status: next.status,
              reason: body.reason ?? null
            }
          }
        });
      }

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "mes.work_order_status_updated",
        entityType: "work_order",
        entityId: next.id,
        metadata: {
          fromStatus: workOrder.status,
          toStatus: next.status,
          reason: body.reason ?? null
        }
      });

      return next;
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

      const operation = await prisma.workOrderOperation.findFirst({
        where: {
          id: operationId,
          workOrderId
        },
        include: {
          workOrder: {
            select: {
              id: true,
              line: true
            }
          },
          assignedUser: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          }
        }
      });

      if (!operation) {
        throw new AppError(404, "WORK_ORDER_OPERATION_NOT_FOUND", `Operation ${operationId} not found`);
      }

      assertLineScope(req, operation.workOrder.line);

      if (!canTransitionStatus(operation.status, body.status, validOperationTransitions)) {
        throw new AppError(409, "INVALID_OPERATION_STATUS_TRANSITION", `Cannot transition ${operation.status} -> ${body.status}`);
      }

      if (body.assignedUserId) {
        const eligible = await isUserEligibleForLine(body.assignedUserId, operation.workOrder.line);
        if (!eligible) {
          throw new AppError(409, "ASSIGNEE_OUT_OF_SCOPE", `User ${body.assignedUserId} does not have access to ${operation.workOrder.line}`);
        }
      }

      const updated = await prisma.$transaction(async (tx) => {
        const next = await tx.workOrderOperation.update({
          where: { id: operation.id },
          data: {
            status: body.status,
            assignedUserId: body.assignedUserId === undefined ? undefined : body.assignedUserId,
            startedAt:
              body.status === WorkOrderOperationStatus.in_progress && !operation.startedAt
                ? new Date()
                : operation.startedAt,
            completedAt:
              body.status === WorkOrderOperationStatus.completed || body.status === WorkOrderOperationStatus.skipped
                ? new Date()
                : operation.completedAt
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
        });

        await createAuditEvent(tx, {
          actorUserId: auth.user.id,
          action: "mes.work_order_operation_updated",
          entityType: "work_order_operation",
          entityId: next.id,
          metadata: {
            workOrderId: next.workOrderId,
            fromStatus: operation.status,
            toStatus: next.status,
            assignedUserId: next.assignedUserId
          }
        });

        return next;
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

    const workOrder = await prisma.workOrder.findUnique({
      where: { id: workOrderId },
      select: {
        id: true,
        line: true,
        machineId: true,
        status: true,
        producedQuantity: true,
        scrapQuantity: true
      }
    });

    if (!workOrder) {
      throw new AppError(404, "WORK_ORDER_NOT_FOUND", `Work order ${workOrderId} not found`);
    }

    assertLineScope(req, workOrder.line);

    if (body.machineId) {
      await assertMachineMatchesLine(body.machineId, workOrder.line);
    }

    if ((body.type === ProductionEventType.good_count || body.type === ProductionEventType.scrap_count) && !body.quantity) {
      throw new AppError(422, "EVENT_QUANTITY_REQUIRED", "Quantity is required for good_count and scrap_count events");
    }

    const updated = await prisma.$transaction(async (tx) => {
      const event = await tx.productionEvent.create({
        data: {
          workOrderId: workOrder.id,
          line: workOrder.line,
          machineId: body.machineId ?? workOrder.machineId,
          actorUserId: auth.user.id,
          type: body.type,
          quantity: body.quantity,
          note: body.note?.trim(),
          metadata: body.metadata as Prisma.InputJsonValue | undefined,
          occurredAt: body.occurredAt ?? new Date()
        }
      });

      let nextProduced = workOrder.producedQuantity;
      let nextScrap = workOrder.scrapQuantity;

      if (event.type === ProductionEventType.good_count) {
        nextProduced += event.quantity ?? 0;
      }

      if (event.type === ProductionEventType.scrap_count) {
        nextScrap += event.quantity ?? 0;
      }

      const order = await tx.workOrder.update({
        where: { id: workOrder.id },
        data: {
          producedQuantity: nextProduced,
          scrapQuantity: nextScrap
        },
        include: workOrderBaseInclude
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "mes.production_event_logged",
        entityType: "work_order",
        entityId: workOrder.id,
        metadata: {
          eventId: event.id,
          type: event.type,
          quantity: event.quantity,
          producedQuantity: order.producedQuantity,
          scrapQuantity: order.scrapQuantity
        }
      });

      return {
        event,
        order
      };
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
