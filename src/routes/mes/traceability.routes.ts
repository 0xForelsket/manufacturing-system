import { Router } from "express";
import { assertLineScope, requireAuthContext } from "../../auth/permissions.js";
import { AppError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { requirePermission } from "../../middleware/rbac.js";
import { createAuditEvent } from "../../services/audit-service.js";
import {
  lotConsumptionBodySchema,
  materialLotCreateBodySchema,
  materialLotListQuerySchema,
  workOrderParamsSchema
} from "../mes.js";

export const traceabilityRoutes = Router();
const mesRouter = traceabilityRoutes;

mesRouter.post("/mes/material-lots", requirePermission("mes:manage"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = materialLotCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    const created = await prisma.$transaction(async (tx) => {
      const lot = await tx.materialLot.create({
        data: {
          line: body.line,
          lotCode: body.lotCode.trim(),
          partNumber: body.partNumber.trim(),
          supplier: body.supplier?.trim(),
          quantityReceived: body.quantityReceived,
          quantityRemaining: body.quantityReceived,
          receivedByUserId: auth.user.id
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
        actorUserId: auth.user.id,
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

    res.status(201).json({
      lotId: created.id,
      line: created.line,
      lotCode: created.lotCode,
      partNumber: created.partNumber,
      supplier: created.supplier,
      quantityReceived: created.quantityReceived,
      quantityRemaining: created.quantityRemaining,
      receivedAt: created.receivedAt,
      createdAt: created.createdAt,
      receivedBy: created.receivedBy
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/material-lots", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = materialLotListQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    const items = await prisma.materialLot.findMany({
      where: {
        line: query.line,
        partNumber: query.partNumber
      },
      orderBy: { receivedAt: "desc" },
      take: query.limit,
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

    res.status(200).json({
      items: items.map((item) => ({
        lotId: item.id,
        line: item.line,
        lotCode: item.lotCode,
        partNumber: item.partNumber,
        supplier: item.supplier,
        quantityReceived: item.quantityReceived,
        quantityRemaining: item.quantityRemaining,
        receivedAt: item.receivedAt,
        createdAt: item.createdAt,
        receivedBy: item.receivedBy
      }))
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.post("/mes/work-orders/:workOrderId/lot-consumptions", requirePermission("mes:execute"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { workOrderId } = workOrderParamsSchema.parse(req.params);
    const body = lotConsumptionBodySchema.parse(req.body);

    const [workOrder, lot] = await Promise.all([
      prisma.workOrder.findUnique({
        where: { id: workOrderId },
        select: {
          id: true,
          line: true
        }
      }),
      prisma.materialLot.findUnique({
        where: { id: body.lotId },
        select: {
          id: true,
          line: true,
          quantityRemaining: true
        }
      })
    ]);

    if (!workOrder) {
      throw new AppError(404, "WORK_ORDER_NOT_FOUND", `Work order ${workOrderId} not found`);
    }
    if (!lot) {
      throw new AppError(404, "LOT_NOT_FOUND", `Material lot ${body.lotId} not found`);
    }

    assertLineScope(req, workOrder.line);

    if (lot.line !== workOrder.line) {
      throw new AppError(409, "LOT_LINE_MISMATCH", `Lot ${lot.id} is assigned to ${lot.line}, not ${workOrder.line}`);
    }

    if (lot.quantityRemaining < body.quantity) {
      throw new AppError(409, "LOT_INSUFFICIENT_QUANTITY", `Lot ${lot.id} has only ${lot.quantityRemaining} remaining`);
    }

    const consumed = await prisma.$transaction(async (tx) => {
      const consumption = await tx.lotConsumption.create({
        data: {
          lotId: lot.id,
          workOrderId: workOrder.id,
          quantity: body.quantity,
          actorUserId: auth.user.id,
          consumedAt: body.consumedAt ?? new Date()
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
            decrement: body.quantity
          }
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "mes.material_lot_consumed",
        entityType: "work_order",
        entityId: workOrder.id,
        metadata: {
          lotId: lot.id,
          quantity: body.quantity
        }
      });

      return consumption;
    });

    res.status(201).json({
      consumptionId: consumed.id,
      workOrderId: consumed.workOrderId,
      quantity: consumed.quantity,
      consumedAt: consumed.consumedAt,
      lot: consumed.lot,
      actor: consumed.actor
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/work-orders/:workOrderId/genealogy", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const { workOrderId } = workOrderParamsSchema.parse(req.params);

    const workOrder = await prisma.workOrder.findUnique({
      where: { id: workOrderId },
      select: {
        id: true,
        line: true,
        orderCode: true,
        partNumber: true
      }
    });

    if (!workOrder) {
      throw new AppError(404, "WORK_ORDER_NOT_FOUND", `Work order ${workOrderId} not found`);
    }

    assertLineScope(req, workOrder.line);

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

    res.status(200).json({
      workOrder: {
        workOrderId: workOrder.id,
        line: workOrder.line,
        orderCode: workOrder.orderCode,
        partNumber: workOrder.partNumber
      },
      lots: consumptions.map((item) => ({
        consumptionId: item.id,
        quantity: item.quantity,
        consumedAt: item.consumedAt,
        lot: item.lot,
        actor: item.actor
      })),
      nonconformances: nonconformances.map((item) => ({
        nonconformanceId: item.id,
        status: item.status,
        category: item.category,
        severity: item.severity,
        description: item.description,
        lotId: item.lotId,
        createdAt: item.createdAt,
        createdBy: item.createdBy
      }))
    });
  } catch (error) {
    next(error);
  }
});
