import {
  Prisma,
  ProductionEventType,
  SignatureMeaning,
  SignatureMethod,
  WorkOrderOperationStatus,
  WorkOrderStatus
} from "@prisma/client";
import { verifySecret } from "../../auth/secret.js";
import { AppError } from "../../lib/errors.js";
import { sha256 } from "../../lib/hash.js";
import { prisma } from "../../lib/prisma.js";
import { createAuditEvent } from "../audit-service.js";
import { workOrderBaseInclude } from "../includes.js";
import {
  assertMachineMatchesLine,
  assertPlanningLockouts,
  canTransitionStatus,
  deriveScheduledEndAt,
  isUserEligibleForLine,
  validOperationTransitions,
  validWorkOrderTransitions
} from "../../routes/mes/schemas.js";

export interface WorkOrderListFilter {
  line: string;
  machineId?: string;
  status?: WorkOrderStatus;
}

export function buildWorkOrderListWhere(filter: WorkOrderListFilter): Prisma.WorkOrderWhereInput {
  return {
    line: filter.line,
    ...(filter.machineId ? { machineId: filter.machineId } : {}),
    ...(filter.status ? { status: filter.status } : {})
  };
}

const workOrderDetailsInclude = Prisma.validator<Prisma.WorkOrderInclude>()({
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
});

export interface WorkOrderListInput {
  line: string;
  machineId?: string;
  status?: WorkOrderStatus;
  limit: number;
  cursorWorkOrderId?: string;
}

export async function listWorkOrders(input: WorkOrderListInput) {
  if (input.machineId) {
    await assertMachineMatchesLine(input.machineId, input.line);
  }

  if (input.cursorWorkOrderId) {
    const cursorOrder = await prisma.workOrder.findUnique({
      where: {
        id: input.cursorWorkOrderId
      },
      select: {
        id: true,
        line: true
      }
    });
    if (!cursorOrder || cursorOrder.line !== input.line) {
      throw new AppError(400, "INVALID_CURSOR", "Cursor is invalid");
    }
  }

  const take = input.limit + 1;
  const items = await prisma.workOrder.findMany({
    where: buildWorkOrderListWhere({
      line: input.line,
      machineId: input.machineId,
      status: input.status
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
    ...(input.cursorWorkOrderId
      ? {
        cursor: {
          id: input.cursorWorkOrderId
        },
        skip: 1
      }
      : {}),
    include: workOrderBaseInclude
  });

  const hasMore = items.length > input.limit;
  const sliced = hasMore ? items.slice(0, input.limit) : items;
  const last = sliced[sliced.length - 1];

  return {
    items: sliced,
    hasMore,
    nextCursorWorkOrderId: hasMore && last ? last.id : null
  };
}

export interface CreateWorkOrderInput {
  actorUserId: string;
  line: string;
  machineId?: string;
  orderCode: string;
  partNumber: string;
  description?: string;
  targetQuantity: number;
  priority: number;
  plannedDurationMinutes?: number;
  scheduledStartAt?: Date;
  dueAt?: Date;
  schedulerNote?: string;
  operations: Array<{
    sequence: number;
    code: string;
    name: string;
    assignedUserId?: string;
  }>;
}

export async function createWorkOrder(input: CreateWorkOrderInput) {
  if (input.machineId) {
    await assertMachineMatchesLine(input.machineId, input.line);
  }

  const sequences = new Set<number>();
  for (const operation of input.operations) {
    if (sequences.has(operation.sequence)) {
      throw new AppError(409, "DUPLICATE_OPERATION_SEQUENCE", `Duplicate operation sequence ${operation.sequence}`);
    }
    sequences.add(operation.sequence);

    if (operation.assignedUserId) {
      const eligible = await isUserEligibleForLine(operation.assignedUserId, input.line);
      if (!eligible) {
        throw new AppError(409, "ASSIGNEE_OUT_OF_SCOPE", `User ${operation.assignedUserId} does not have access to ${input.line}`);
      }
    }
  }

  await assertPlanningLockouts({
    line: input.line,
    machineId: input.machineId ?? null,
    scheduledStartAt: input.scheduledStartAt ?? null,
    scheduledEndAt: deriveScheduledEndAt(input.scheduledStartAt, input.plannedDurationMinutes)
  });

  return prisma.$transaction(async (tx) => {
    const workOrder = await tx.workOrder.create({
      data: {
        line: input.line,
        machineId: input.machineId,
        orderCode: input.orderCode.trim(),
        partNumber: input.partNumber.trim(),
        description: input.description?.trim(),
        targetQuantity: input.targetQuantity,
        priority: input.priority,
        plannedDurationMinutes: input.plannedDurationMinutes,
        scheduledStartAt: input.scheduledStartAt,
        scheduledEndAt: deriveScheduledEndAt(input.scheduledStartAt, input.plannedDurationMinutes),
        dueAt: input.dueAt,
        schedulerNote: input.schedulerNote?.trim() || null,
        createdByUserId: input.actorUserId,
        operations: {
          create: input.operations.map((operation) => ({
            sequence: operation.sequence,
            code: operation.code.trim(),
            name: operation.name.trim(),
            assignedUserId: operation.assignedUserId
          }))
        }
      },
      include: workOrderBaseInclude
    });

    await createAuditEvent(tx, {
      actorUserId: input.actorUserId,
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
}

export async function getWorkOrderDetails(workOrderId: string) {
  return prisma.workOrder.findUnique({
    where: { id: workOrderId },
    include: workOrderDetailsInclude
  });
}

export interface UpdateWorkOrderStatusInput {
  actorUserId: string;
  ipAddress: string;
  workOrderId: string;
  status: WorkOrderStatus;
  reason?: string;
  credential?: string;
  method?: SignatureMethod;
  deviceId?: string;
  assertLineAccess?: (line: string) => void;
}

export async function updateWorkOrderStatus(input: UpdateWorkOrderStatusInput) {
  const [workOrder, currentUser] = await Promise.all([
    prisma.workOrder.findUnique({
      where: { id: input.workOrderId },
      include: workOrderBaseInclude
    }),
    prisma.user.findUnique({
      where: { id: input.actorUserId },
      select: {
        authSecret: true
      }
    })
  ]);

  if (!workOrder) {
    throw new AppError(404, "WORK_ORDER_NOT_FOUND", `Work order ${input.workOrderId} not found`);
  }

  if (!currentUser) {
    throw new AppError(401, "UNAUTHORIZED", "Authentication required");
  }

  input.assertLineAccess?.(workOrder.line);

  if (!canTransitionStatus(workOrder.status, input.status, validWorkOrderTransitions)) {
    throw new AppError(409, "INVALID_WORK_ORDER_STATUS_TRANSITION", `Cannot transition ${workOrder.status} -> ${input.status}`);
  }

  if ((input.status === WorkOrderStatus.completed || input.status === WorkOrderStatus.cancelled) && workOrder.status !== input.status) {
    if (!input.credential) {
      throw new AppError(422, "MES_SIGNATURE_REQUIRED", "Credential is required to complete or cancel a work order");
    }

    const validCredential = await verifySecret(input.credential, currentUser.authSecret);
    if (!validCredential) {
      throw new AppError(401, "REAUTH_FAILED", "Signature re-authentication failed");
    }
  }

  return prisma.$transaction(async (tx) => {
    const next = await tx.workOrder.update({
      where: { id: input.workOrderId },
      data: {
        status: input.status,
        startedAt:
          input.status === WorkOrderStatus.in_progress && !workOrder.startedAt
            ? new Date()
            : workOrder.startedAt,
        startedByUserId:
          input.status === WorkOrderStatus.in_progress && !workOrder.startedByUserId
            ? input.actorUserId
            : workOrder.startedByUserId,
        completedAt:
          input.status === WorkOrderStatus.completed || input.status === WorkOrderStatus.cancelled
            ? new Date()
            : workOrder.completedAt,
        completedByUserId:
          input.status === WorkOrderStatus.completed || input.status === WorkOrderStatus.cancelled
            ? input.actorUserId
            : workOrder.completedByUserId
      },
      include: workOrderBaseInclude
    });

    if ((input.status === WorkOrderStatus.completed || input.status === WorkOrderStatus.cancelled) && workOrder.status !== input.status) {
      const contentHash = sha256(JSON.stringify({
        workOrderId: next.id,
        status: next.status,
        targetQuantity: next.targetQuantity,
        producedQuantity: next.producedQuantity,
        scrapQuantity: next.scrapQuantity
      }));

      await tx.eSignature.create({
        data: {
          userId: input.actorUserId,
          documentType: "work_order",
          documentId: next.id,
          documentVersion: 1,
          meaning: input.status === WorkOrderStatus.completed ? SignatureMeaning.COMPLETED_BY : SignatureMeaning.APPROVER,
          method: input.method ?? SignatureMethod.pin,
          ipAddress: input.ipAddress,
          deviceId: input.deviceId ?? "mes-console",
          contentHash,
          metadata: {
            orderCode: next.orderCode,
            status: next.status,
            reason: input.reason ?? null
          }
        }
      });
    }

    await createAuditEvent(tx, {
      actorUserId: input.actorUserId,
      action: "mes.work_order_status_updated",
      entityType: "work_order",
      entityId: next.id,
      metadata: {
        fromStatus: workOrder.status,
        toStatus: next.status,
        reason: input.reason ?? null
      }
    });

    return next;
  });
}

export interface UpdateWorkOrderOperationInput {
  actorUserId: string;
  workOrderId: string;
  operationId: string;
  status: WorkOrderOperationStatus;
  assignedUserId?: string | null;
  assertLineAccess?: (line: string) => void;
}

export async function updateWorkOrderOperation(input: UpdateWorkOrderOperationInput) {
  const operation = await prisma.workOrderOperation.findFirst({
    where: {
      id: input.operationId,
      workOrderId: input.workOrderId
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
    throw new AppError(404, "WORK_ORDER_OPERATION_NOT_FOUND", `Operation ${input.operationId} not found`);
  }
  input.assertLineAccess?.(operation.workOrder.line);

  if (!canTransitionStatus(operation.status, input.status, validOperationTransitions)) {
    throw new AppError(409, "INVALID_OPERATION_STATUS_TRANSITION", `Cannot transition ${operation.status} -> ${input.status}`);
  }

  if (input.assignedUserId) {
    const eligible = await isUserEligibleForLine(input.assignedUserId, operation.workOrder.line);
    if (!eligible) {
      throw new AppError(409, "ASSIGNEE_OUT_OF_SCOPE", `User ${input.assignedUserId} does not have access to ${operation.workOrder.line}`);
    }
  }

  const updated = await prisma.$transaction(async (tx) => {
    const next = await tx.workOrderOperation.update({
      where: { id: operation.id },
      data: {
        status: input.status,
        assignedUserId: input.assignedUserId === undefined ? undefined : input.assignedUserId,
        startedAt:
          input.status === WorkOrderOperationStatus.in_progress && !operation.startedAt
            ? new Date()
            : operation.startedAt,
        completedAt:
          input.status === WorkOrderOperationStatus.completed || input.status === WorkOrderOperationStatus.skipped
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
      actorUserId: input.actorUserId,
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

  return { operation, updated };
}

export interface RecordProductionEventInput {
  actorUserId: string;
  workOrderId: string;
  type: ProductionEventType;
  quantity?: number;
  note?: string;
  metadata?: Prisma.InputJsonValue;
  occurredAt?: Date;
  machineId?: string;
  assertLineAccess?: (line: string) => void;
}

export async function recordProductionEvent(input: RecordProductionEventInput) {
  const workOrder = await prisma.workOrder.findUnique({
    where: { id: input.workOrderId },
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
    throw new AppError(404, "WORK_ORDER_NOT_FOUND", `Work order ${input.workOrderId} not found`);
  }

  input.assertLineAccess?.(workOrder.line);

  if (input.machineId) {
    await assertMachineMatchesLine(input.machineId, workOrder.line);
  }

  if ((input.type === ProductionEventType.good_count || input.type === ProductionEventType.scrap_count) && !input.quantity) {
    throw new AppError(422, "EVENT_QUANTITY_REQUIRED", "Quantity is required for good_count and scrap_count events");
  }

  return prisma.$transaction(async (tx) => {
    const event = await tx.productionEvent.create({
      data: {
        workOrderId: workOrder.id,
        line: workOrder.line,
        machineId: input.machineId ?? workOrder.machineId,
        actorUserId: input.actorUserId,
        type: input.type,
        quantity: input.quantity,
        note: input.note?.trim(),
        metadata: input.metadata,
        occurredAt: input.occurredAt ?? new Date()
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
      actorUserId: input.actorUserId,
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
}
