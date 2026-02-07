import { MesExceptionStatus, Prisma } from "@prisma/client";
import { Router } from "express";
import { assertLineScope, requireAuthContext } from "../../auth/permissions.js";
import { decodeCursorToken, encodeCursorToken } from "../../lib/cursor.js";
import { AppError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { requirePermission } from "../../middleware/rbac.js";
import { createAuditEvent } from "../../services/audit-service.js";
import { mesExceptionInclude } from "../../services/includes.js";
import {
  DEFAULT_EXCEPTION_ESCALATION_POLICY,
  normalizeEscalationRoles
} from "../../services/mes-exception-escalation-service.js";
import {
  buildMesExceptionListWhere,
  buildMesExceptionOrderBy,
  buildMesExceptionTake
} from "../../services/mes/exception-service.js";
import {
  assertMachineMatchesLine,
  buildDefaultEscalationPolicy,
  canTransitionStatus,
  compareExceptionSeverity,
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
  resolveSnoozeUntilFromNextShift,
  validMesExceptionTransitions
} from "./schemas.js";
import {
  mapExceptionEscalationEvent,
  mapExceptionEscalationPolicy,
  mapMesException
} from "./mappers.js";

export const exceptionsRoutes = Router();
const mesRouter = exceptionsRoutes;

mesRouter.post("/mes/exceptions", requirePermission("mes:execute"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = mesExceptionCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    if (body.machineId) {
      await assertMachineMatchesLine(body.machineId, body.line);
    }

    if (body.workOrderId) {
      const workOrder = await prisma.workOrder.findUnique({
        where: { id: body.workOrderId },
        select: {
          line: true
        }
      });
      if (!workOrder) {
        throw new AppError(404, "WORK_ORDER_NOT_FOUND", `Work order ${body.workOrderId} not found`);
      }
      if (workOrder.line !== body.line) {
        throw new AppError(409, "WORK_ORDER_LINE_MISMATCH", `Work order ${body.workOrderId} is assigned to ${workOrder.line}, not ${body.line}`);
      }
    }

    const policy = await prisma.exceptionEscalationPolicy.findUnique({
      where: {
        line: body.line
      },
      select: {
        id: true,
        acknowledgeWithinMinutes: true,
        resolveWithinMinutes: true
      }
    });

    const now = new Date();
    const acknowledgeWithinMinutes = policy?.acknowledgeWithinMinutes ?? DEFAULT_EXCEPTION_ESCALATION_POLICY.acknowledgeWithinMinutes;
    const resolveWithinMinutes = policy?.resolveWithinMinutes ?? DEFAULT_EXCEPTION_ESCALATION_POLICY.resolveWithinMinutes;
    const ackDueAt = new Date(now.getTime() + acknowledgeWithinMinutes * 60 * 1000);
    const resolveDueAt = new Date(now.getTime() + resolveWithinMinutes * 60 * 1000);

    const created = await prisma.$transaction(async (tx) => {
      const mesException = await tx.mesException.create({
        data: {
          line: body.line,
          machineId: body.machineId,
          workOrderId: body.workOrderId,
          type: body.type.trim().toLowerCase(),
          severity: body.severity,
          title: body.title.trim(),
          description: body.description?.trim(),
          raisedByUserId: auth.user.id,
          ackDueAt,
          resolveDueAt
        },
        include: {
          raisedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          owner: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          acknowledgedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          resolvedBy: {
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
        action: "mes.exception_created",
        entityType: "mes_exception",
        entityId: mesException.id,
        metadata: {
          line: mesException.line,
          machineId: mesException.machineId,
            workOrderId: mesException.workOrderId,
            type: mesException.type,
            severity: mesException.severity,
            ackDueAt: mesException.ackDueAt,
            resolveDueAt: mesException.resolveDueAt,
            escalationPolicyId: policy?.id ?? null
          }
        });

      return mesException;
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

    if (query.machineId) {
      await assertMachineMatchesLine(query.machineId, query.line);
    }

    const where = buildMesExceptionListWhere({
      line: query.line,
      status: query.status,
      machineId: query.machineId,
      workOrderId: query.workOrderId,
      ownerUserId: query.ownerUserId,
      includeSnoozed: query.includeSnoozed,
      search: query.search,
      cursor
    });
    const orderBy = buildMesExceptionOrderBy(query.sort);
    const take = buildMesExceptionTake(query.sort, query.limit);

    let items = await prisma.mesException.findMany({
      where,
      orderBy,
      take,
      include: mesExceptionInclude
    });

    if (query.sort === "severity") {
      items = items
        .slice()
        .sort((left, right) => compareExceptionSeverity(left.severity, right.severity) || right.createdAt.getTime() - left.createdAt.getTime());
    }

    const hasMore = query.sort === "createdAt" && items.length > query.limit;
    const sliced = hasMore ? items.slice(0, query.limit) : items;
    const last = sliced[sliced.length - 1];
    const nextCursor = hasMore && last
      ? encodeCursorToken({
        createdAt: last.createdAt.toISOString(),
        exceptionId: last.id
      })
      : null;

    res.status(200).json({
      items: sliced.map(mapMesException),
      page: {
        hasMore,
        nextCursor
      }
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

    const existing = await prisma.mesException.findUnique({
      where: { id: exceptionId }
    });

    if (!existing) {
      throw new AppError(404, "MES_EXCEPTION_NOT_FOUND", `MES exception ${exceptionId} not found`);
    }

    assertLineScope(req, existing.line);

    if (!canTransitionStatus(existing.status, MesExceptionStatus.acknowledged, validMesExceptionTransitions)) {
      throw new AppError(409, "INVALID_MES_EXCEPTION_STATUS_TRANSITION", `Cannot transition ${existing.status} -> acknowledged`);
    }

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.mesException.update({
        where: { id: existing.id },
        data: {
          status: MesExceptionStatus.acknowledged,
          acknowledgedAt: new Date(),
          acknowledgedByUserId: auth.user.id,
          acknowledgementNote:
            body.acknowledgementNote === undefined
              ? existing.acknowledgementNote
              : (body.acknowledgementNote.trim() || null)
        },
        include: {
          raisedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          owner: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          acknowledgedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          resolvedBy: {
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
        action: "mes.exception_acknowledged",
        entityType: "mes_exception",
        entityId: next.id,
        metadata: {
          fromStatus: existing.status,
          toStatus: next.status,
          acknowledgementNote: next.acknowledgementNote
        }
      });

      return next;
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

    const existing = await prisma.mesException.findUnique({
      where: { id: exceptionId }
    });

    if (!existing) {
      throw new AppError(404, "MES_EXCEPTION_NOT_FOUND", `MES exception ${exceptionId} not found`);
    }

    assertLineScope(req, existing.line);

    if (!canTransitionStatus(existing.status, MesExceptionStatus.resolved, validMesExceptionTransitions)) {
      throw new AppError(409, "INVALID_MES_EXCEPTION_STATUS_TRANSITION", `Cannot transition ${existing.status} -> resolved`);
    }

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.mesException.update({
        where: { id: existing.id },
        data: {
          status: MesExceptionStatus.resolved,
          resolvedAt: new Date(),
          resolvedByUserId: auth.user.id,
          resolutionNote: body.resolutionNote.trim()
        },
        include: {
          raisedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          owner: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          acknowledgedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          resolvedBy: {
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
        action: "mes.exception_resolved",
        entityType: "mes_exception",
        entityId: next.id,
        metadata: {
          fromStatus: existing.status,
          toStatus: next.status,
          resolutionNote: next.resolutionNote
        }
      });

      return next;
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

    const existing = await prisma.mesException.findUnique({
      where: {
        id: exceptionId
      }
    });

    if (!existing) {
      throw new AppError(404, "MES_EXCEPTION_NOT_FOUND", `MES exception ${exceptionId} not found`);
    }

    assertLineScope(req, existing.line);

    if (body.ownerUserId) {
      const eligible = await isUserEligibleForLine(body.ownerUserId, existing.line);
      if (!eligible) {
        throw new AppError(409, "OWNER_SCOPE_MISMATCH", "Owner must have access to the exception line");
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.mesException.update({
        where: {
          id: existing.id
        },
        data: {
          ownerUserId: body.ownerUserId
        },
        include: {
          raisedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          owner: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          acknowledgedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          resolvedBy: {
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
        action: "mes.exception_owner_updated",
        entityType: "mes_exception",
        entityId: next.id,
        metadata: {
          fromOwnerUserId: existing.ownerUserId,
          toOwnerUserId: next.ownerUserId
        }
      });

      return next;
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

    const existing = await prisma.mesException.findUnique({
      where: {
        id: exceptionId
      }
    });

    if (!existing) {
      throw new AppError(404, "MES_EXCEPTION_NOT_FOUND", `MES exception ${exceptionId} not found`);
    }

    assertLineScope(req, existing.line);

    if (existing.status === MesExceptionStatus.resolved) {
      throw new AppError(409, "MES_EXCEPTION_ALREADY_RESOLVED", "Cannot snooze a resolved exception");
    }

    const now = new Date();
    let snoozedUntil: Date | null = null;
    let snoozeReason: string | null = null;
    if (!body.clear) {
      if (body.snoozedUntil) {
        if (body.snoozedUntil <= now) {
          throw new AppError(422, "INVALID_SNOOZE_UNTIL", "snoozedUntil must be in the future");
        }
        snoozedUntil = body.snoozedUntil;
      } else {
        snoozedUntil = await resolveSnoozeUntilFromNextShift(existing.line, now);
      }

      snoozeReason = body.snoozeReason?.trim() || (body.toNextShift || !body.snoozedUntil ? "Snoozed to next shift." : null);
    }

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.mesException.update({
        where: {
          id: existing.id
        },
        data: {
          snoozedUntil,
          snoozeReason
        },
        include: {
          raisedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          owner: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          acknowledgedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          resolvedBy: {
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
        action: "mes.exception_snoozed",
        entityType: "mes_exception",
        entityId: next.id,
        metadata: {
          previousSnoozedUntil: existing.snoozedUntil,
          snoozedUntil: next.snoozedUntil,
          snoozeReason: next.snoozeReason,
          cleared: body.clear ?? false
        }
      });

      return next;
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

    const uniqueIds = Array.from(new Set(body.exceptionIds));
    const existingItems = await prisma.mesException.findMany({
      where: {
        id: {
          in: uniqueIds
        }
      },
      select: {
        id: true,
        line: true,
        status: true,
        acknowledgementNote: true
      }
    });
    const existingById = new Map(existingItems.map((item) => [item.id, item]));

    const results: Array<{
      exceptionId: string;
      success: boolean;
      error?: { code: string; message: string };
      exception?: ReturnType<typeof mapMesException>;
    }> = [];

    for (const exceptionId of uniqueIds) {
      const existing = existingById.get(exceptionId);
      if (!existing) {
        results.push({
          exceptionId,
          success: false,
          error: {
            code: "MES_EXCEPTION_NOT_FOUND",
            message: `MES exception ${exceptionId} not found`
          }
        });
        continue;
      }

      if (existing.line !== body.line) {
        results.push({
          exceptionId,
          success: false,
          error: {
            code: "MES_EXCEPTION_LINE_MISMATCH",
            message: `MES exception ${exceptionId} is assigned to ${existing.line}, not ${body.line}`
          }
        });
        continue;
      }

      if (!canTransitionStatus(existing.status, MesExceptionStatus.acknowledged, validMesExceptionTransitions)) {
        results.push({
          exceptionId,
          success: false,
          error: {
            code: "INVALID_MES_EXCEPTION_STATUS_TRANSITION",
            message: `Cannot transition ${existing.status} -> acknowledged`
          }
        });
        continue;
      }

      const updated = await prisma.$transaction(async (tx) => {
        const next = await tx.mesException.update({
          where: {
            id: existing.id
          },
          data: {
            status: MesExceptionStatus.acknowledged,
            acknowledgedAt: new Date(),
            acknowledgedByUserId: auth.user.id,
            acknowledgementNote:
              body.acknowledgementNote === undefined
                ? existing.acknowledgementNote
                : (body.acknowledgementNote.trim() || null)
          },
          include: {
            raisedBy: {
              select: {
                id: true,
                displayName: true,
                email: true
              }
            },
            owner: {
              select: {
                id: true,
                displayName: true,
                email: true
              }
            },
            acknowledgedBy: {
              select: {
                id: true,
                displayName: true,
                email: true
              }
            },
            resolvedBy: {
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
          action: "mes.exception_acknowledged",
          entityType: "mes_exception",
          entityId: next.id,
          metadata: {
            fromStatus: existing.status,
            toStatus: next.status,
            acknowledgementNote: next.acknowledgementNote,
            bulk: true
          }
        });

        return next;
      });

      results.push({
        exceptionId,
        success: true,
        exception: mapMesException(updated)
      });
    }

    const successCount = results.filter((item) => item.success).length;
    res.status(200).json({
      line: body.line,
      summary: {
        total: results.length,
        success: successCount,
        failed: results.length - successCount
      },
      results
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

    const uniqueIds = Array.from(new Set(body.exceptionIds));
    const existingItems = await prisma.mesException.findMany({
      where: {
        id: {
          in: uniqueIds
        }
      },
      select: {
        id: true,
        line: true,
        status: true
      }
    });
    const existingById = new Map(existingItems.map((item) => [item.id, item]));

    const results: Array<{
      exceptionId: string;
      success: boolean;
      error?: { code: string; message: string };
      exception?: ReturnType<typeof mapMesException>;
    }> = [];

    for (const exceptionId of uniqueIds) {
      const existing = existingById.get(exceptionId);
      if (!existing) {
        results.push({
          exceptionId,
          success: false,
          error: {
            code: "MES_EXCEPTION_NOT_FOUND",
            message: `MES exception ${exceptionId} not found`
          }
        });
        continue;
      }

      if (existing.line !== body.line) {
        results.push({
          exceptionId,
          success: false,
          error: {
            code: "MES_EXCEPTION_LINE_MISMATCH",
            message: `MES exception ${exceptionId} is assigned to ${existing.line}, not ${body.line}`
          }
        });
        continue;
      }

      if (!canTransitionStatus(existing.status, MesExceptionStatus.resolved, validMesExceptionTransitions)) {
        results.push({
          exceptionId,
          success: false,
          error: {
            code: "INVALID_MES_EXCEPTION_STATUS_TRANSITION",
            message: `Cannot transition ${existing.status} -> resolved`
          }
        });
        continue;
      }

      const updated = await prisma.$transaction(async (tx) => {
        const next = await tx.mesException.update({
          where: {
            id: existing.id
          },
          data: {
            status: MesExceptionStatus.resolved,
            resolvedAt: new Date(),
            resolvedByUserId: auth.user.id,
            resolutionNote: body.resolutionNote.trim()
          },
          include: {
            raisedBy: {
              select: {
                id: true,
                displayName: true,
                email: true
              }
            },
            owner: {
              select: {
                id: true,
                displayName: true,
                email: true
              }
            },
            acknowledgedBy: {
              select: {
                id: true,
                displayName: true,
                email: true
              }
            },
            resolvedBy: {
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
          action: "mes.exception_resolved",
          entityType: "mes_exception",
          entityId: next.id,
          metadata: {
            fromStatus: existing.status,
            toStatus: next.status,
            resolutionNote: next.resolutionNote,
            bulk: true
          }
        });

        return next;
      });

      results.push({
        exceptionId,
        success: true,
        exception: mapMesException(updated)
      });
    }

    const successCount = results.filter((item) => item.success).length;
    res.status(200).json({
      line: body.line,
      summary: {
        total: results.length,
        success: successCount,
        failed: results.length - successCount
      },
      results
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/exception-escalation-policy", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = exceptionEscalationPolicyQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    const policy = await prisma.exceptionEscalationPolicy.findUnique({
      where: {
        line: query.line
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

    const normalizedRoles = Array.from(new Set(body.escalationRoles.map((role) => role.trim().toLowerCase())));

    const updated = await prisma.$transaction(async (tx) => {
      const policy = await tx.exceptionEscalationPolicy.upsert({
        where: {
          line: body.line
        },
        create: {
          line: body.line,
          acknowledgeWithinMinutes: body.acknowledgeWithinMinutes,
          resolveWithinMinutes: body.resolveWithinMinutes,
          escalationIntervalMinutes: body.escalationIntervalMinutes,
          escalationRoles: normalizedRoles as Prisma.InputJsonValue,
          active: body.active,
          createdByUserId: auth.user.id,
          updatedByUserId: auth.user.id
        },
        update: {
          acknowledgeWithinMinutes: body.acknowledgeWithinMinutes,
          resolveWithinMinutes: body.resolveWithinMinutes,
          escalationIntervalMinutes: body.escalationIntervalMinutes,
          escalationRoles: normalizedRoles as Prisma.InputJsonValue,
          active: body.active,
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
        action: "mes.exception_escalation_policy_upserted",
        entityType: "exception_escalation_policy",
        entityId: policy.id,
        metadata: {
          line: policy.line,
          acknowledgeWithinMinutes: policy.acknowledgeWithinMinutes,
          resolveWithinMinutes: policy.resolveWithinMinutes,
          escalationIntervalMinutes: policy.escalationIntervalMinutes,
          escalationRoles: normalizeEscalationRoles(policy.escalationRoles),
          active: policy.active
        }
      });

      return policy;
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

    if (query.exceptionId) {
      const existing = await prisma.mesException.findUnique({
        where: {
          id: query.exceptionId
        },
        select: {
          line: true
        }
      });

      if (!existing) {
        throw new AppError(404, "MES_EXCEPTION_NOT_FOUND", `MES exception ${query.exceptionId} not found`);
      }

      if (existing.line !== query.line) {
        throw new AppError(
          409,
          "MES_EXCEPTION_LINE_MISMATCH",
          `MES exception ${query.exceptionId} is assigned to ${existing.line}, not ${query.line}`
        );
      }
    }

    const items = await prisma.exceptionEscalationEvent.findMany({
      where: {
        line: query.line,
        exceptionId: query.exceptionId
      },
      orderBy: {
        createdAt: "desc"
      },
      take: query.limit,
      include: {
        triggeredBy: {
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
                createdAt: true,
                line: true
              }
            }
      }
    });

    res.status(200).json({
      items: items.map(mapExceptionEscalationEvent)
    });
  } catch (error) {
    next(error);
  }
});
