import { AppError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { createAuditEvent } from "../audit-service.js";

export interface CreateMaterialLotInput {
  actorUserId: string;
  line: string;
  lotCode: string;
  partNumber: string;
  supplier?: string;
  quantityReceived: number;
}

export async function createMaterialLot(input: CreateMaterialLotInput) {
  return prisma.$transaction(async (tx) => {
    const lot = await tx.materialLot.create({
      data: {
        line: input.line,
        lotCode: input.lotCode.trim(),
        partNumber: input.partNumber.trim(),
        supplier: input.supplier?.trim(),
        quantityReceived: input.quantityReceived,
        quantityRemaining: input.quantityReceived,
        receivedByUserId: input.actorUserId
      },
      include: {
        receivedBy: {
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
      action: "mes.material_lot_received",
      entityType: "material_lot",
      entityId: lot.id,
      metadata: {
        line: lot.line,
        lotCode: lot.lotCode,
        partNumber: lot.partNumber,
        quantityReceived: lot.quantityReceived
      }
    });

    return lot;
  });
}

export interface ListMaterialLotsInput {
  line: string;
  partNumber?: string;
  limit: number;
}

export function listMaterialLots(input: ListMaterialLotsInput) {
  return prisma.materialLot.findMany({
    where: {
      line: input.line,
      partNumber: input.partNumber
    },
    orderBy: { receivedAt: "desc" },
    take: input.limit,
    include: {
      receivedBy: {
        select: {
          id: true,
          displayName: true,
          email: true
        }
      }
    }
  });
}

export interface ConsumeLotInput {
  actorUserId: string;
  workOrderId: string;
  lotId: string;
  quantity: number;
  consumedAt?: Date;
  assertLineAccess?: (line: string) => void;
}

export async function consumeLot(input: ConsumeLotInput) {
  const [workOrder, lot] = await Promise.all([
    prisma.workOrder.findUnique({
      where: { id: input.workOrderId },
      select: {
        id: true,
        line: true
      }
    }),
    prisma.materialLot.findUnique({
      where: { id: input.lotId },
      select: {
        id: true,
        line: true,
        quantityRemaining: true
      }
    })
  ]);

  if (!workOrder) {
    throw new AppError(404, "WORK_ORDER_NOT_FOUND", `Work order ${input.workOrderId} not found`);
  }
  if (!lot) {
    throw new AppError(404, "LOT_NOT_FOUND", `Material lot ${input.lotId} not found`);
  }

  input.assertLineAccess?.(workOrder.line);

  if (lot.line !== workOrder.line) {
    throw new AppError(409, "LOT_LINE_MISMATCH", `Lot ${lot.id} is assigned to ${lot.line}, not ${workOrder.line}`);
  }

  if (lot.quantityRemaining < input.quantity) {
    throw new AppError(409, "LOT_INSUFFICIENT_QUANTITY", `Lot ${lot.id} has only ${lot.quantityRemaining} remaining`);
  }

  const consumed = await prisma.$transaction(async (tx) => {
    const consumption = await tx.lotConsumption.create({
      data: {
        lotId: lot.id,
        workOrderId: workOrder.id,
        quantity: input.quantity,
        actorUserId: input.actorUserId,
        consumedAt: input.consumedAt ?? new Date()
      },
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
    });

    await tx.materialLot.update({
      where: { id: lot.id },
      data: {
        quantityRemaining: {
          decrement: input.quantity
        }
      }
    });

    await createAuditEvent(tx, {
      actorUserId: input.actorUserId,
      action: "mes.material_lot_consumed",
      entityType: "work_order",
      entityId: workOrder.id,
      metadata: {
        lotId: lot.id,
        quantity: input.quantity
      }
    });

    return consumption;
  });

  return {
    workOrder,
    consumed
  };
}

export interface GenealogyInput {
  workOrderId: string;
  assertLineAccess?: (line: string) => void;
}

export async function getWorkOrderGenealogy(input: GenealogyInput) {
  const workOrder = await prisma.workOrder.findUnique({
    where: { id: input.workOrderId },
    select: {
      id: true,
      line: true,
      orderCode: true,
      partNumber: true
    }
  });

  if (!workOrder) {
    throw new AppError(404, "WORK_ORDER_NOT_FOUND", `Work order ${input.workOrderId} not found`);
  }

  input.assertLineAccess?.(workOrder.line);

  const [consumptions, nonconformances] = await Promise.all([
    prisma.lotConsumption.findMany({
      where: {
        workOrderId: workOrder.id
      },
      orderBy: {
        consumedAt: "asc"
      },
      include: {
        lot: {
          select: {
            id: true,
            lotCode: true,
            partNumber: true,
            supplier: true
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
    }),
    prisma.nonconformance.findMany({
      where: {
        OR: [
          { workOrderId: workOrder.id },
          {
            lotId: {
              in: (
                await prisma.lotConsumption.findMany({
                  where: { workOrderId: workOrder.id },
                  select: { lotId: true }
                })
              ).map((item) => item.lotId)
            }
          }
        ]
      },
      orderBy: {
        createdAt: "desc"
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
    })
  ]);

  return {
    workOrder,
    consumptions,
    nonconformances
  };
}
