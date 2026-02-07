import { Router } from "express";
import { assertLineScope, requireAuthContext } from "../../auth/permissions.js";
import { requirePermission } from "../../middleware/rbac.js";
import {
  consumeLot,
  createMaterialLot,
  getWorkOrderGenealogy,
  listMaterialLots
} from "../../services/mes/traceability-service.js";
import {
  lotConsumptionBodySchema,
  materialLotCreateBodySchema,
  materialLotListQuerySchema,
  workOrderParamsSchema
} from "./schemas.js";

export const traceabilityRoutes = Router();

traceabilityRoutes.post("/mes/material-lots", requirePermission("mes:manage"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = materialLotCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    const created = await createMaterialLot({
      actorUserId: auth.user.id,
      line: body.line,
      lotCode: body.lotCode,
      partNumber: body.partNumber,
      supplier: body.supplier,
      quantityReceived: body.quantityReceived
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

traceabilityRoutes.get("/mes/material-lots", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = materialLotListQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    const items = await listMaterialLots({
      line: query.line,
      partNumber: query.partNumber,
      limit: query.limit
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

traceabilityRoutes.post("/mes/work-orders/:workOrderId/lot-consumptions", requirePermission("mes:execute"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { workOrderId } = workOrderParamsSchema.parse(req.params);
    const body = lotConsumptionBodySchema.parse(req.body);

    const { consumed } = await consumeLot({
      actorUserId: auth.user.id,
      workOrderId,
      lotId: body.lotId,
      quantity: body.quantity,
      consumedAt: body.consumedAt,
      assertLineAccess: (line) => assertLineScope(req, line)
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

traceabilityRoutes.get("/mes/work-orders/:workOrderId/genealogy", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const { workOrderId } = workOrderParamsSchema.parse(req.params);

    const genealogy = await getWorkOrderGenealogy({
      workOrderId,
      assertLineAccess: (line) => assertLineScope(req, line)
    });

    res.status(200).json({
      workOrder: {
        workOrderId: genealogy.workOrder.id,
        line: genealogy.workOrder.line,
        orderCode: genealogy.workOrder.orderCode,
        partNumber: genealogy.workOrder.partNumber
      },
      lots: genealogy.consumptions.map((item) => ({
        consumptionId: item.id,
        quantity: item.quantity,
        consumedAt: item.consumedAt,
        lot: item.lot,
        actor: item.actor
      })),
      nonconformances: genealogy.nonconformances.map((item) => ({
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
