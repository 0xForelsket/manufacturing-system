import {
  MesExceptionStatus,
  Prisma,
  ShiftHandoverStatus,
  WorkOrderOperationStatus,
  WorkOrderStatus
} from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { createAuditEvent } from "../audit-service.js";

export interface GetUserPreferenceInput {
  userId: string;
  line: string;
  namespace: string;
}

export function getUserPreference(input: GetUserPreferenceInput) {
  return prisma.userPreference.findUnique({
    where: {
      userId_line_namespace: {
        userId: input.userId,
        line: input.line,
        namespace: input.namespace
      }
    }
  });
}

export interface UpsertUserPreferenceInput {
  actorUserId: string;
  line: string;
  namespace: string;
  payload: Record<string, unknown>;
}

export async function upsertUserPreference(input: UpsertUserPreferenceInput) {
  return prisma.$transaction(async (tx) => {
    const preference = await tx.userPreference.upsert({
      where: {
        userId_line_namespace: {
          userId: input.actorUserId,
          line: input.line,
          namespace: input.namespace
        }
      },
      create: {
        userId: input.actorUserId,
        line: input.line,
        namespace: input.namespace,
        payload: input.payload as Prisma.InputJsonValue
      },
      update: {
        payload: input.payload as Prisma.InputJsonValue
      }
    });

    await createAuditEvent(tx, {
      actorUserId: input.actorUserId,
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
}

export interface GetMyWorkInput {
  userId: string;
  line: string;
  dueWindowDays: number;
  canManage: boolean;
}

export async function getMyWork(input: GetMyWorkInput) {
  const now = new Date();
  const dueWindowEnd = new Date(now.getTime() + input.dueWindowDays * 24 * 60 * 60 * 1000);

  const exceptionFilters: Prisma.MesExceptionWhereInput[] = [
    {
      line: input.line
    },
    {
      status: {
        in: [MesExceptionStatus.open, MesExceptionStatus.acknowledged]
      }
    }
  ];
  if (!input.canManage) {
    exceptionFilters.push({
      OR: [
        { ownerUserId: input.userId },
        { raisedByUserId: input.userId }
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
        line: input.line,
        assigneeUserId: input.userId,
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
        assignedUserId: input.userId,
        status: {
          in: [WorkOrderOperationStatus.planned, WorkOrderOperationStatus.in_progress]
        },
        workOrder: {
          line: input.line,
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
        line: input.line,
        status: ShiftHandoverStatus.draft,
        ...(input.canManage ? {} : { createdByUserId: input.userId })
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

  return {
    generatedAt: now,
    exceptions,
    assignments,
    operations,
    handovers
  };
}
