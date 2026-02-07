import { MesExceptionStatus, Prisma, ShiftHandoverStatus } from "@prisma/client";
import { Router } from "express";
import { assertLineScope, requireAuthContext } from "../../auth/permissions.js";
import { AppError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { requirePermission } from "../../middleware/rbac.js";
import { createAuditEvent } from "../../services/audit-service.js";
import {
  assertValidShiftWindow,
  handoverCreateBodySchema,
  handoverCurrentQuerySchema,
  handoverEntryCreateBodySchema,
  handoverListQuerySchema,
  handoverParamsSchema,
  handoverSignoffBodySchema,
  handoverTemplateCreateBodySchema,
  handoverTemplateParamsSchema,
  handoverTemplateQuerySchema,
  handoverTemplateUpdateBodySchema,
  parseHandoverTemplateEntries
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

    const items = await prisma.shiftHandoverTemplate.findMany({
      where: {
        line: query.line,
        shiftCode: query.shiftCode
      },
      orderBy: [{ shiftCode: "asc" }, { name: "asc" }],
      take: query.limit,
      include: {
        createdBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        updatedBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        }
      }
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

    const created = await prisma.$transaction(async (tx) => {
      const template = await tx.shiftHandoverTemplate.create({
        data: {
          line: body.line,
          name: body.name.trim(),
          shiftCode: body.shiftCode,
          durationMinutes: body.durationMinutes,
          summaryTemplate: body.summaryTemplate?.trim() || null,
          entryTemplates: body.entryTemplates ? (body.entryTemplates as Prisma.InputJsonValue) : undefined,
          createdByUserId: auth.user.id,
          updatedByUserId: auth.user.id
        },
        include: {
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          updatedBy: {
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
        action: "mes.handover_template_created",
        entityType: "shift_handover_template",
        entityId: template.id,
        metadata: {
          line: template.line,
          shiftCode: template.shiftCode,
          durationMinutes: template.durationMinutes
        }
      });

      return template;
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

    const existing = await prisma.shiftHandoverTemplate.findUnique({
      where: {
        id: templateId
      }
    });

    if (!existing) {
      throw new AppError(404, "HANDOVER_TEMPLATE_NOT_FOUND", `Handover template ${templateId} not found`);
    }

    assertLineScope(req, existing.line);

    const updated = await prisma.$transaction(async (tx) => {
      const template = await tx.shiftHandoverTemplate.update({
        where: {
          id: existing.id
        },
        data: {
          name: body.name === undefined ? undefined : body.name.trim(),
          shiftCode: body.shiftCode,
          durationMinutes: body.durationMinutes,
          summaryTemplate:
            body.summaryTemplate === undefined
              ? undefined
              : (body.summaryTemplate?.trim() || null),
          entryTemplates: body.entryTemplates ? (body.entryTemplates as Prisma.InputJsonValue) : undefined,
          updatedByUserId: auth.user.id
        },
        include: {
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          updatedBy: {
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
        action: "mes.handover_template_updated",
        entityType: "shift_handover_template",
        entityId: template.id,
        metadata: {
          line: template.line,
          shiftCode: template.shiftCode,
          durationMinutes: template.durationMinutes
        }
      });

      return template;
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

    const existing = await prisma.shiftHandoverTemplate.findUnique({
      where: {
        id: templateId
      }
    });

    if (!existing) {
      throw new AppError(404, "HANDOVER_TEMPLATE_NOT_FOUND", `Handover template ${templateId} not found`);
    }

    assertLineScope(req, existing.line);

    await prisma.$transaction(async (tx) => {
      await tx.shiftHandoverTemplate.delete({
        where: {
          id: existing.id
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "mes.handover_template_deleted",
        entityType: "shift_handover_template",
        entityId: existing.id,
        metadata: {
          line: existing.line,
          name: existing.name
        }
      });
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

    const template = body.templateId
      ? await prisma.shiftHandoverTemplate.findUnique({
        where: {
          id: body.templateId
        }
      })
      : null;
    if (body.templateId && !template) {
      throw new AppError(404, "HANDOVER_TEMPLATE_NOT_FOUND", `Handover template ${body.templateId} not found`);
    }
    if (template && template.line !== body.line) {
      throw new AppError(
        409,
        "HANDOVER_TEMPLATE_LINE_MISMATCH",
        `Handover template ${template.id} is assigned to ${template.line}, not ${body.line}`
      );
    }

    const startedAt = body.startedAt ?? new Date();
    const endedAt =
      body.endedAt ??
      (template ? new Date(startedAt.getTime() + template.durationMinutes * 60_000) : null);
    const shiftCode = body.shiftCode ?? template?.shiftCode;
    if (!shiftCode) {
      throw new AppError(422, "SHIFT_CODE_REQUIRED", "shiftCode is required when no template is provided");
    }
    if (!endedAt) {
      throw new AppError(422, "SHIFT_END_REQUIRED", "endedAt is required when no template is provided");
    }
    assertValidShiftWindow(startedAt, endedAt);

    const prefillEntries = template ? parseHandoverTemplateEntries(template.entryTemplates) : [];
    const summary = body.summary?.trim() || template?.summaryTemplate?.trim() || null;

    const created = await prisma.$transaction(async (tx) => {
      const handover = await tx.shiftHandover.create({
        data: {
          line: body.line,
          shiftCode,
          startedAt,
          endedAt,
          summary,
          sourceTemplateId: template?.id ?? null,
          createdByUserId: auth.user.id
        }
      });

      if (prefillEntries.length > 0) {
        await tx.shiftHandoverEntry.createMany({
          data: prefillEntries.map((entry) => ({
            handoverId: handover.id,
            line: handover.line,
            category: entry.category,
            priority: entry.priority,
            title: entry.title,
            details: entry.details,
            carriedForward: false,
            resolved: false,
            createdByUserId: auth.user.id
          }))
        });
      }

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "mes.handover_created",
        entityType: "shift_handover",
        entityId: handover.id,
        metadata: {
          line: handover.line,
          shiftCode: handover.shiftCode,
          startedAt: handover.startedAt,
          endedAt: handover.endedAt,
          sourceTemplateId: handover.sourceTemplateId,
          prefilledEntries: prefillEntries.length
        }
      });

      return tx.shiftHandover.findUniqueOrThrow({
        where: {
          id: handover.id
        },
        include: {
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          signedOffBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          _count: {
            select: {
              entries: true
            }
          }
        }
      });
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

    const now = new Date();

    const current = await prisma.shiftHandover.findFirst({
      where: {
        line: query.line,
        startedAt: { lte: now },
        endedAt: { gte: now }
      },
      orderBy: [
        { status: "asc" },
        { startedAt: "desc" }
      ],
      include: {
        createdBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        signedOffBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        entries: {
          orderBy: {
            createdAt: "asc"
          },
          include: {
            createdBy: {
              select: {
                id: true,
                displayName: true,
                email: true
              }
            },
            exception: {
              select: {
                id: true,
                status: true,
                title: true,
                severity: true,
                createdAt: true
              }
            }
          }
        },
        _count: {
          select: {
            entries: true
          }
        }
      }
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

    const items = await prisma.shiftHandover.findMany({
      where: {
        line: query.line,
        status: query.status
      },
      orderBy: {
        startedAt: "desc"
      },
      take: query.limit,
      include: {
        createdBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        signedOffBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        _count: {
          select: {
            entries: true
          }
        }
      }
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

    const handover = await prisma.shiftHandover.findUnique({
      where: {
        id: handoverId
      },
      include: {
        createdBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        signedOffBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        entries: {
          orderBy: {
            createdAt: "asc"
          },
          include: {
            createdBy: {
              select: {
                id: true,
                displayName: true,
                email: true
              }
            },
            exception: {
              select: {
                id: true,
                status: true,
                title: true,
                severity: true,
                createdAt: true
              }
            }
          }
        },
        _count: {
          select: {
            entries: true
          }
        }
      }
    });

    if (!handover) {
      throw new AppError(404, "HANDOVER_NOT_FOUND", `Handover ${handoverId} not found`);
    }

    assertLineScope(req, handover.line);

    res.status(200).json(mapShiftHandover(handover));
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/handovers/:handoverId/print-summary", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const { handoverId } = handoverParamsSchema.parse(req.params);

    const handover = await prisma.shiftHandover.findUnique({
      where: {
        id: handoverId
      },
      include: {
        createdBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        signedOffBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        entries: {
          orderBy: {
            createdAt: "asc"
          },
          include: {
            createdBy: {
              select: {
                id: true,
                displayName: true,
                email: true
              }
            },
            exception: {
              select: {
                id: true,
                status: true,
                title: true,
                severity: true,
                createdAt: true
              }
            }
          }
        },
        _count: {
          select: {
            entries: true
          }
        }
      }
    });

    if (!handover) {
      throw new AppError(404, "HANDOVER_NOT_FOUND", `Handover ${handoverId} not found`);
    }

    assertLineScope(req, handover.line);

    const now = new Date();
    const unresolvedExceptions = handover.entries
      .filter((entry) => entry.exception && (entry.exception.status === MesExceptionStatus.open || entry.exception.status === MesExceptionStatus.acknowledged))
      .map((entry) => {
        const ageMinutes = entry.exception
          ? Math.max(0, Math.round((now.getTime() - entry.exception.createdAt.getTime()) / 60_000))
          : 0;
        return {
          entryId: entry.id,
          exceptionId: entry.exception?.id ?? null,
          title: entry.exception?.title ?? entry.title,
          severity: entry.exception?.severity ?? entry.priority,
          status: entry.exception?.status ?? "open",
          ageMinutes
        };
      });

    const printableTitle = `${handover.line} Shift ${handover.shiftCode} Handover`;

    res.status(200).json({
      handover: mapShiftHandover(handover),
      summary: {
        generatedAt: now,
        totalEntries: handover.entries.length,
        unresolvedEntries: handover.entries.filter((entry) => !entry.resolved).length,
        carriedForwardEntries: handover.entries.filter((entry) => entry.carriedForward).length,
        unresolvedExceptions
      },
      printable: {
        title: printableTitle,
        line: handover.line,
        shiftCode: handover.shiftCode,
        startedAt: handover.startedAt,
        endedAt: handover.endedAt,
        signedOffAt: handover.signedOffAt
      }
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

    const handover = await prisma.shiftHandover.findUnique({
      where: {
        id: handoverId
      }
    });

    if (!handover) {
      throw new AppError(404, "HANDOVER_NOT_FOUND", `Handover ${handoverId} not found`);
    }

    assertLineScope(req, handover.line);

    if (handover.status !== ShiftHandoverStatus.draft) {
      throw new AppError(409, "HANDOVER_LOCKED", "Handover is already signed off");
    }

    if (body.exceptionId) {
      const linked = await prisma.mesException.findUnique({
        where: {
          id: body.exceptionId
        },
        select: {
          line: true
        }
      });

      if (!linked) {
        throw new AppError(404, "MES_EXCEPTION_NOT_FOUND", `MES exception ${body.exceptionId} not found`);
      }

      if (linked.line !== handover.line) {
        throw new AppError(
          409,
          "MES_EXCEPTION_LINE_MISMATCH",
          `MES exception ${body.exceptionId} is assigned to ${linked.line}, not ${handover.line}`
        );
      }
    }

    const created = await prisma.$transaction(async (tx) => {
      const entry = await tx.shiftHandoverEntry.create({
        data: {
          handoverId: handover.id,
          line: handover.line,
          category: body.category.trim().toLowerCase(),
          priority: body.priority,
          title: body.title.trim(),
          details: body.details?.trim() || null,
          exceptionId: body.exceptionId || null,
          carriedForward: body.carriedForward ?? false,
          resolved: body.resolved ?? false,
          createdByUserId: auth.user.id
        },
        include: {
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          exception: {
            select: {
              id: true,
              status: true,
              title: true,
              severity: true,
              createdAt: true
            }
          }
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "mes.handover_entry_added",
        entityType: "shift_handover_entry",
        entityId: entry.id,
        metadata: {
          handoverId: handover.id,
          line: handover.line,
          category: entry.category,
          priority: entry.priority,
          exceptionId: entry.exceptionId,
          carriedForward: entry.carriedForward
        }
      });

      return entry;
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

    const existing = await prisma.shiftHandover.findUnique({
      where: {
        id: handoverId
      }
    });

    if (!existing) {
      throw new AppError(404, "HANDOVER_NOT_FOUND", `Handover ${handoverId} not found`);
    }

    assertLineScope(req, existing.line);

    if (existing.status !== ShiftHandoverStatus.draft) {
      throw new AppError(409, "HANDOVER_LOCKED", "Handover is already signed off");
    }

    const signed = await prisma.$transaction(async (tx) => {
      const unresolvedExceptions = await tx.mesException.findMany({
        where: {
          line: existing.line,
          status: {
            in: [MesExceptionStatus.open, MesExceptionStatus.acknowledged]
          }
        },
        select: {
          id: true,
          severity: true,
          title: true,
          description: true,
          status: true
        }
      });

      const existingExceptionEntries = await tx.shiftHandoverEntry.findMany({
        where: {
          handoverId: existing.id,
          exceptionId: {
            not: null
          }
        },
        select: {
          exceptionId: true
        }
      });

      const existingExceptionIds = new Set(
        existingExceptionEntries
          .map((entry) => entry.exceptionId)
          .filter((exceptionId): exceptionId is string => Boolean(exceptionId))
      );

      const carryForwardData = unresolvedExceptions
        .filter((exception) => !existingExceptionIds.has(exception.id))
        .map((exception) => ({
          handoverId: existing.id,
          line: existing.line,
          category: "exception",
          priority: exception.severity,
          title: exception.title,
          details: exception.description ?? `Auto carried forward (${exception.status}).`,
          exceptionId: exception.id,
          carriedForward: true,
          resolved: false,
          createdByUserId: auth.user.id
        }));

      if (carryForwardData.length > 0) {
        await tx.shiftHandoverEntry.createMany({
          data: carryForwardData,
          skipDuplicates: true
        });
      }

      const next = await tx.shiftHandover.update({
        where: {
          id: existing.id
        },
        data: {
          status: ShiftHandoverStatus.signed_off,
          signedOffByUserId: auth.user.id,
          signedOffAt: new Date(),
          summary: body.summary?.trim() || existing.summary
        },
        include: {
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          signedOffBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          entries: {
            orderBy: {
              createdAt: "asc"
            },
            include: {
              createdBy: {
                select: {
                  id: true,
                  displayName: true,
                  email: true
                }
              },
              exception: {
                select: {
                  id: true,
                  status: true,
                  title: true,
                  severity: true,
                  createdAt: true
                }
              }
            }
          },
          _count: {
            select: {
              entries: true
            }
          }
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "mes.handover_signed_off",
        entityType: "shift_handover",
        entityId: next.id,
        metadata: {
          line: next.line,
          shiftCode: next.shiftCode,
          signedOffAt: next.signedOffAt,
          carryForwardCount: carryForwardData.length
        }
      });

      return next;
    });

    res.status(200).json(mapShiftHandover(signed));
  } catch (error) {
    next(error);
  }
});
