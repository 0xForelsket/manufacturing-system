import {
  MesExceptionStatus,
  Prisma,
  ShiftHandoverStatus,
  WorkOrderOperationStatus,
  WorkOrderStatus
} from "@prisma/client";
import { Router } from "express";
import { assertLineScope, hasPermission, requireAuthContext } from "../../auth/permissions.js";
import { prisma } from "../../lib/prisma.js";
import { requirePermission } from "../../middleware/rbac.js";
import { createAuditEvent } from "../../services/audit-service.js";
import {
  mapMesException,
  mapShiftHandover,
  mapUserPreference,
  mesMyWorkQuerySchema,
  mesPreferenceQuerySchema,
  mesPreferenceUpsertBodySchema,
  normalizePreferencePayload
} from "../mes.js";

export const preferencesRoutes = Router();
const mesRouter = preferencesRoutes;

mesRouter.get("/mes/preferences", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const query = mesPreferenceQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    const preference = await prisma.userPreference.findUnique({
      where: {
        userId_line_namespace: {
          userId: auth.user.id,
          line: query.line,
          namespace: query.namespace
        }
      }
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

mesRouter.put("/mes/preferences", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = mesPreferenceUpsertBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    const normalizedPayload = normalizePreferencePayload(body.namespace, body.payload);

    const updated = await prisma.$transaction(async (tx) => {
      const preference = await tx.userPreference.upsert({
        where: {
          userId_line_namespace: {
            userId: auth.user.id,
            line: body.line,
            namespace: body.namespace
          }
        },
        create: {
          userId: auth.user.id,
          line: body.line,
          namespace: body.namespace,
          payload: normalizedPayload as Prisma.InputJsonValue
        },
        update: {
          payload: normalizedPayload as Prisma.InputJsonValue
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "mes.preference_upserted",
        entityType: "user_preference",
        entityId: preference.id,
        metadata: {
          line: preference.line,
          namespace: preference.namespace
        }
      });

      return preference;
    });

    res.status(200).json(mapUserPreference(updated));
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/my-work", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const query = mesMyWorkQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    const now = new Date();
    const dueWindowEnd = new Date(now.getTime() + query.dueWindowDays * 24 * 60 * 60 * 1000);
    const canManage = hasPermission(auth, "mes:manage");

    const exceptionFilters: Prisma.MesExceptionWhereInput[] = [
      {
        line: query.line
      },
      {
        status: {
          in: [MesExceptionStatus.open, MesExceptionStatus.acknowledged]
        }
      }
    ];
    if (!canManage) {
      exceptionFilters.push({
        OR: [
          { ownerUserId: auth.user.id },
          { raisedByUserId: auth.user.id }
        ]
      });
    }

    const [exceptions, assignments, operations, handovers] = await Promise.all([
      prisma.mesException.findMany({
        where: {
          AND: exceptionFilters
        },
        orderBy: [{ ackDueAt: "asc" }, { createdAt: "desc" }],
        take: 25,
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
      }),
      prisma.skillAssignment.findMany({
        where: {
          line: query.line,
          assigneeUserId: auth.user.id,
          status: {
            in: ["assigned", "in_progress"]
          },
          dueAt: {
            lte: dueWindowEnd
          }
        },
        orderBy: [{ dueAt: "asc" }, { createdAt: "desc" }],
        take: 25,
        include: {
          skill: {
            select: {
              id: true,
              key: true,
              name: true
            }
          }
        }
      }),
      prisma.workOrderOperation.findMany({
        where: {
          assignedUserId: auth.user.id,
          status: {
            in: [WorkOrderOperationStatus.planned, WorkOrderOperationStatus.in_progress]
          },
          workOrder: {
            line: query.line,
            status: {
              in: [WorkOrderStatus.planned, WorkOrderStatus.in_progress]
            }
          }
        },
        orderBy: [{ sequence: "asc" }, { createdAt: "desc" }],
        take: 25,
        include: {
          workOrder: {
            select: {
              id: true,
              orderCode: true,
              partNumber: true,
              status: true,
              scheduledStartAt: true,
              dueAt: true
            }
          }
        }
      }),
      prisma.shiftHandover.findMany({
        where: {
          line: query.line,
          status: ShiftHandoverStatus.draft,
          ...(canManage ? {} : { createdByUserId: auth.user.id })
        },
        orderBy: [{ startedAt: "desc" }],
        take: 15,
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
      })
    ]);

    res.status(200).json({
      line: query.line,
      generatedAt: now,
      dueWindowDays: query.dueWindowDays,
      summary: {
        exceptions: exceptions.length,
        retrainingDueSoon: assignments.length,
        assignedOperations: operations.length,
        pendingHandovers: handovers.length
      },
      exceptions: exceptions.map(mapMesException),
      retrainingDueSoon: assignments.map((assignment) => ({
        assignmentId: assignment.id,
        skillId: assignment.skill.id,
        skillKey: assignment.skill.key,
        skillName: assignment.skill.name,
        status: assignment.status,
        dueAt: assignment.dueAt,
        updatedAt: assignment.updatedAt
      })),
      assignedOperations: operations.map((operation) => ({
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
      pendingHandovers: handovers.map(mapShiftHandover)
    });
  } catch (error) {
    next(error);
  }
});
