import { Prisma } from "@prisma/client";
import { Router } from "express";
import { assertLineScope, requireAuthContext } from "../../auth/permissions.js";
import { AppError } from "../../lib/errors.js";
import { requirePermission } from "../../middleware/rbac.js";
import {
  createHandover,
  createHandoverEntry,
  createHandoverTemplate,
  deleteHandoverTemplate,
  getCurrentHandover,
  getHandoverById,
  getHandoverPrintSummary,
  listHandovers,
  listHandoverTemplates,
  signoffHandover,
  updateHandoverTemplate
} from "../../services/mes/handover-service.js";
import {
  handoverCreateBodySchema,
  handoverCurrentQuerySchema,
  handoverEntryCreateBodySchema,
  handoverListQuerySchema,
  handoverParamsSchema,
  handoverSignoffBodySchema,
  handoverTemplateCreateBodySchema,
  handoverTemplateParamsSchema,
  handoverTemplateQuerySchema,
  handoverTemplateUpdateBodySchema
} from "./schemas.js";
import {
  mapShiftHandover,
  mapShiftHandoverEntry,
  mapShiftHandoverTemplate
} from "./mappers.js";

export const handoversRoutes = Router();
const mesRouter = handoversRoutes;

mesRouter.get("/mes/handovers/templates", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = handoverTemplateQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    const items = await listHandoverTemplates({
      line: query.line,
      shiftCode: query.shiftCode,
      limit: query.limit
    });

    res.status(200).json({
      items: items.map(mapShiftHandoverTemplate)
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.post("/mes/handovers/templates", requirePermission("mes:plan"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = handoverTemplateCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    const created = await createHandoverTemplate({
      actorUserId: auth.user.id,
      line: body.line,
      name: body.name,
      shiftCode: body.shiftCode,
      durationMinutes: body.durationMinutes,
      summaryTemplate: body.summaryTemplate,
      entryTemplates: body.entryTemplates ? (body.entryTemplates as Prisma.InputJsonValue) : undefined
    });

    res.status(201).json(mapShiftHandoverTemplate(created));
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      next(new AppError(409, "HANDOVER_TEMPLATE_CONFLICT", "Template name already exists for this line"));
      return;
    }

    next(error);
  }
});

mesRouter.patch("/mes/handovers/templates/:templateId", requirePermission("mes:plan"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { templateId } = handoverTemplateParamsSchema.parse(req.params);
    const body = handoverTemplateUpdateBodySchema.parse(req.body);

    const updated = await updateHandoverTemplate({
      actorUserId: auth.user.id,
      templateId,
      name: body.name,
      shiftCode: body.shiftCode,
      durationMinutes: body.durationMinutes,
      summaryTemplate: body.summaryTemplate,
      entryTemplates: body.entryTemplates ? (body.entryTemplates as Prisma.InputJsonValue) : undefined,
      assertLineAccess: (line) => assertLineScope(req, line)
    });

    res.status(200).json(mapShiftHandoverTemplate(updated));
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      next(new AppError(409, "HANDOVER_TEMPLATE_CONFLICT", "Template name already exists for this line"));
      return;
    }

    next(error);
  }
});

mesRouter.delete("/mes/handovers/templates/:templateId", requirePermission("mes:plan"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { templateId } = handoverTemplateParamsSchema.parse(req.params);

    await deleteHandoverTemplate({
      actorUserId: auth.user.id,
      templateId,
      assertLineAccess: (line) => assertLineScope(req, line)
    });

    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

mesRouter.post("/mes/handovers", requirePermission("mes:plan"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = handoverCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    const created = await createHandover({
      actorUserId: auth.user.id,
      line: body.line,
      shiftCode: body.shiftCode,
      startedAt: body.startedAt,
      endedAt: body.endedAt,
      summary: body.summary,
      templateId: body.templateId
    });

    res.status(201).json(mapShiftHandover(created));
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/handovers/current", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = handoverCurrentQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    const current = await getCurrentHandover({
      line: query.line
    });

    if (!current) {
      res.status(200).json({ handover: null });
      return;
    }

    res.status(200).json({ handover: mapShiftHandover(current) });
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/handovers", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = handoverListQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    const items = await listHandovers({
      line: query.line,
      status: query.status,
      limit: query.limit
    });

    res.status(200).json({
      items: items.map(mapShiftHandover)
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/handovers/:handoverId", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const { handoverId } = handoverParamsSchema.parse(req.params);

    const handover = await getHandoverById({
      handoverId,
      assertLineAccess: (line) => assertLineScope(req, line)
    });

    res.status(200).json(mapShiftHandover(handover));
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/handovers/:handoverId/print-summary", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const { handoverId } = handoverParamsSchema.parse(req.params);

    const summary = await getHandoverPrintSummary({
      handoverId,
      assertLineAccess: (line) => assertLineScope(req, line)
    });

    res.status(200).json({
      handover: mapShiftHandover(summary.handover),
      summary: summary.summary,
      printable: summary.printable
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.post("/mes/handovers/:handoverId/entries", requirePermission("mes:plan"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { handoverId } = handoverParamsSchema.parse(req.params);
    const body = handoverEntryCreateBodySchema.parse(req.body);

    const created = await createHandoverEntry({
      actorUserId: auth.user.id,
      handoverId,
      category: body.category,
      priority: body.priority,
      title: body.title,
      details: body.details,
      exceptionId: body.exceptionId,
      carriedForward: body.carriedForward,
      resolved: body.resolved,
      assertLineAccess: (line) => assertLineScope(req, line)
    });

    res.status(201).json(mapShiftHandoverEntry(created));
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      next(new AppError(409, "HANDOVER_ENTRY_DUPLICATE", "Entry already exists for this handover/exception"));
      return;
    }

    next(error);
  }
});

mesRouter.post("/mes/handovers/:handoverId/signoff", requirePermission("mes:manage"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { handoverId } = handoverParamsSchema.parse(req.params);
    const body = handoverSignoffBodySchema.parse(req.body);

    const signed = await signoffHandover({
      actorUserId: auth.user.id,
      handoverId,
      summary: body.summary,
      assertLineAccess: (line) => assertLineScope(req, line)
    });

    res.status(200).json(mapShiftHandover(signed));
  } catch (error) {
    next(error);
  }
});
