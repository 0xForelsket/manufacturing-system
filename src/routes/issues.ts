import { IssuePriority, IssueStatus, ScopeType } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { assertLineScope, requireAuthContext } from "../auth/permissions.js";
import { AppError } from "../lib/errors.js";
import { prisma } from "../lib/prisma.js";
import { requirePermission } from "../middleware/rbac.js";
import { createAuditEvent } from "../services/audit-service.js";
import { enqueueIssueCreatedNotification } from "../services/notification-queue.js";

const issueBodySchema = z.object({
  machineId: z.string().min(1),
  category: z.string().min(1),
  priority: z.nativeEnum(IssuePriority),
  title: z.string().min(1),
  description: z.string().min(1),
  operationId: z.string().uuid().optional()
});

const issueListQuerySchema = z.object({
  machineId: z.string().min(1),
  status: z.nativeEnum(IssueStatus).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50)
});

const issueParamsSchema = z.object({
  issueId: z.string().min(1)
});

const issueAssignBodySchema = z.object({
  assigneeUserId: z.string().min(1)
});

const issueStatusBodySchema = z.object({
  status: z.nativeEnum(IssueStatus),
  note: z.string().min(1).max(1_000).optional(),
  operationId: z.string().uuid().optional()
});

const validTransitions: Record<IssueStatus, IssueStatus[]> = {
  open: ["in_progress", "resolved", "closed"],
  in_progress: ["open", "resolved", "closed"],
  resolved: ["in_progress", "closed"],
  closed: []
};

function canTransition(fromStatus: IssueStatus, toStatus: IssueStatus): boolean {
  if (fromStatus === toStatus) {
    return true;
  }
  return validTransitions[fromStatus].includes(toStatus);
}

async function isUserEligibleForLine(userId: string, line: string): Promise<boolean> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      role: true,
      scopes: {
        select: {
          scopeType: true,
          scopeValue: true
        }
      }
    }
  });

  if (!user) {
    return false;
  }

  if (user.role === "plant_admin" || user.role === "system_admin") {
    return true;
  }

  return user.scopes.some((scope) => {
    if (scope.scopeType === ScopeType.site && (scope.scopeValue === "*" || scope.scopeValue === "main")) {
      return true;
    }
    return scope.scopeType === ScopeType.line && scope.scopeValue === line;
  });
}

export const issueRouter = Router();

issueRouter.get("/issues", requirePermission("issue:read"), async (req, res, next) => {
  try {
    const query = issueListQuerySchema.parse(req.query);
    const machine = await prisma.machine.findUnique({ where: { id: query.machineId } });

    if (!machine) {
      throw new AppError(404, "MACHINE_NOT_FOUND", `Machine ${query.machineId} not found`);
    }

    assertLineScope(req, machine.line);

    const items = await prisma.issue.findMany({
      where: {
        machineId: query.machineId,
        status: query.status
      },
      orderBy: { createdAt: "desc" },
      take: query.limit,
      include: {
        reporter: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        assignedTo: {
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

    res.status(200).json({
      items: items.map((item) => ({
        issueId: item.id,
        machineId: item.machineId,
        category: item.category,
        priority: item.priority,
        title: item.title,
        description: item.description,
        status: item.status,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
        resolvedAt: item.resolvedAt,
        reporter: item.reporter,
        assignee: item.assignedTo,
        resolvedBy: item.resolvedBy
      }))
    });
  } catch (error) {
    next(error);
  }
});

issueRouter.get("/issues/:issueId/history", requirePermission("issue:read"), async (req, res, next) => {
  try {
    const { issueId } = issueParamsSchema.parse(req.params);
    const issue = await prisma.issue.findUnique({
      where: { id: issueId },
      include: {
        machine: true,
        assignments: {
          orderBy: { createdAt: "desc" },
          include: {
            assignedBy: {
              select: {
                id: true,
                displayName: true,
                email: true
              }
            },
            assignedTo: {
              select: {
                id: true,
                displayName: true,
                email: true
              }
            }
          }
        },
        statusHistory: {
          orderBy: { createdAt: "desc" },
          include: {
            changedBy: {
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

    if (!issue) {
      throw new AppError(404, "ISSUE_NOT_FOUND", `Issue ${issueId} not found`);
    }

    assertLineScope(req, issue.machine.line);

    res.status(200).json({
      issueId: issue.id,
      assignments: issue.assignments.map((item) => ({
        id: item.id,
        createdAt: item.createdAt,
        assignedBy: item.assignedBy,
        assignedTo: item.assignedTo
      })),
      statusHistory: issue.statusHistory.map((item) => ({
        id: item.id,
        fromStatus: item.fromStatus,
        toStatus: item.toStatus,
        note: item.note,
        createdAt: item.createdAt,
        changedBy: item.changedBy
      }))
    });
  } catch (error) {
    next(error);
  }
});

issueRouter.post("/issues", requirePermission("issue:create"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = issueBodySchema.parse(req.body);

    if (body.operationId) {
      const replayed = await prisma.issue.findUnique({
        where: { operationId: body.operationId }
      });

      if (replayed) {
        res.status(200).json({
          issueId: replayed.id,
          status: replayed.status,
          createdAt: replayed.createdAt,
          notificationQueued: false,
          notificationJobId: undefined,
          notificationDriver: undefined,
          operationReplayed: true
        });
        return;
      }
    }

    const machine = await prisma.machine.findUnique({ where: { id: body.machineId } });

    if (!machine) {
      throw new AppError(404, "MACHINE_NOT_FOUND", `Machine ${body.machineId} not found`);
    }

    assertLineScope(req, machine.line);

    const issue = await prisma.$transaction(async (tx) => {
      const created = await tx.issue.create({
        data: {
          reporterUserId: auth.user.id,
          machineId: body.machineId,
          category: body.category,
          priority: body.priority,
          title: body.title,
          description: body.description,
          operationId: body.operationId
        }
      });

      await tx.issueStatusHistory.create({
        data: {
          issueId: created.id,
          fromStatus: null,
          toStatus: IssueStatus.open,
          changedByUserId: auth.user.id,
          note: "Issue created"
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "issue.created",
        entityType: "issue",
        entityId: created.id,
        metadata: {
          machineId: body.machineId,
          category: body.category,
          priority: body.priority
        }
      });

      return created;
    });

    let notificationQueued = false;
    let notificationJobId: string | undefined;
    let notificationDriver: string | undefined;

    try {
      const result = await enqueueIssueCreatedNotification({
        issueId: issue.id,
        reporterUserId: auth.user.id,
        machineId: issue.machineId,
        category: issue.category,
        priority: issue.priority,
        createdAt: issue.createdAt.toISOString()
      });

      notificationQueued = true;
      notificationJobId = result.jobId;
      notificationDriver = result.driver;

      await createAuditEvent(prisma, {
        actorUserId: auth.user.id,
        action: "issue.notification_enqueued",
        entityType: "issue",
        entityId: issue.id,
        metadata: {
          jobId: result.jobId,
          driver: result.driver
        }
      });
    } catch (queueError) {
      await createAuditEvent(prisma, {
        actorUserId: auth.user.id,
        action: "issue.notification_enqueue_failed",
        entityType: "issue",
        entityId: issue.id,
        metadata: {
          message: queueError instanceof Error ? queueError.message : "Unknown queue error"
        }
      });
    }

    res.status(201).json({
      issueId: issue.id,
      status: issue.status,
      createdAt: issue.createdAt,
      notificationQueued,
      notificationJobId,
      notificationDriver,
      operationReplayed: false
    });
  } catch (error) {
    next(error);
  }
});

issueRouter.patch("/issues/:issueId/assign", requirePermission("issue:update"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { issueId } = issueParamsSchema.parse(req.params);
    const body = issueAssignBodySchema.parse(req.body);

    const issue = await prisma.issue.findUnique({
      where: { id: issueId },
      include: { machine: true }
    });

    if (!issue) {
      throw new AppError(404, "ISSUE_NOT_FOUND", `Issue ${issueId} not found`);
    }

    assertLineScope(req, issue.machine.line);

    const assignee = await prisma.user.findUnique({
      where: { id: body.assigneeUserId },
      select: {
        id: true,
        email: true,
        displayName: true
      }
    });

    if (!assignee) {
      throw new AppError(404, "ASSIGNEE_NOT_FOUND", `Assignee ${body.assigneeUserId} not found`);
    }

    const isEligible = await isUserEligibleForLine(body.assigneeUserId, issue.machine.line);
    if (!isEligible) {
      throw new AppError(409, "ASSIGNEE_OUT_OF_SCOPE", `Assignee ${body.assigneeUserId} is not scoped to line ${issue.machine.line}`);
    }

    const updated = await prisma.$transaction(async (tx) => {
      const nextIssue = await tx.issue.update({
        where: { id: issue.id },
        data: {
          assignedToUserId: assignee.id
        },
        include: {
          reporter: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          assignedTo: {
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

      await tx.issueAssignment.create({
        data: {
          issueId: issue.id,
          assignedToUserId: assignee.id,
          assignedByUserId: auth.user.id
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "issue.assigned",
        entityType: "issue",
        entityId: issue.id,
        metadata: {
          assignedToUserId: assignee.id
        }
      });

      return nextIssue;
    });

    res.status(200).json({
      issueId: updated.id,
      machineId: updated.machineId,
      category: updated.category,
      priority: updated.priority,
      title: updated.title,
      description: updated.description,
      status: updated.status,
      createdAt: updated.createdAt,
      updatedAt: updated.updatedAt,
      resolvedAt: updated.resolvedAt,
      reporter: updated.reporter,
      assignee: updated.assignedTo,
      resolvedBy: updated.resolvedBy
    });
  } catch (error) {
    next(error);
  }
});

issueRouter.patch("/issues/:issueId/status", requirePermission("issue:update"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { issueId } = issueParamsSchema.parse(req.params);
    const body = issueStatusBodySchema.parse(req.body);

    if (body.operationId) {
      const replayed = await prisma.issueStatusHistory.findUnique({
        where: { operationId: body.operationId },
        include: {
          issue: {
            include: {
              machine: true,
              reporter: {
                select: {
                  id: true,
                  displayName: true,
                  email: true
                }
              },
              assignedTo: {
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
          }
        }
      });

      if (replayed) {
        assertLineScope(req, replayed.issue.machine.line);
        res.status(200).json({
          issueId: replayed.issue.id,
          machineId: replayed.issue.machineId,
          category: replayed.issue.category,
          priority: replayed.issue.priority,
          title: replayed.issue.title,
          description: replayed.issue.description,
          status: replayed.issue.status,
          createdAt: replayed.issue.createdAt,
          updatedAt: replayed.issue.updatedAt,
          resolvedAt: replayed.issue.resolvedAt,
          reporter: replayed.issue.reporter,
          assignee: replayed.issue.assignedTo,
          resolvedBy: replayed.issue.resolvedBy,
          operationReplayed: true
        });
        return;
      }
    }

    const issue = await prisma.issue.findUnique({
      where: { id: issueId },
      include: { machine: true }
    });

    if (!issue) {
      throw new AppError(404, "ISSUE_NOT_FOUND", `Issue ${issueId} not found`);
    }

    assertLineScope(req, issue.machine.line);

    if (!canTransition(issue.status, body.status)) {
      throw new AppError(409, "INVALID_STATUS_TRANSITION", `Cannot transition issue from ${issue.status} to ${body.status}`);
    }

    const now = new Date();
    const shouldMarkResolved = body.status === IssueStatus.resolved || body.status === IssueStatus.closed;

    const updated = await prisma.$transaction(async (tx) => {
      const nextIssue = await tx.issue.update({
        where: { id: issue.id },
        data: {
          status: body.status,
          resolvedAt: shouldMarkResolved ? now : null,
          resolvedByUserId: shouldMarkResolved ? auth.user.id : null
        },
        include: {
          reporter: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          assignedTo: {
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

      await tx.issueStatusHistory.create({
        data: {
          issueId: issue.id,
          fromStatus: issue.status,
          toStatus: body.status,
          changedByUserId: auth.user.id,
          note: body.note,
          operationId: body.operationId
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "issue.status_changed",
        entityType: "issue",
        entityId: issue.id,
        metadata: {
          fromStatus: issue.status,
          toStatus: body.status,
          note: body.note ?? null
        }
      });

      return nextIssue;
    });

    res.status(200).json({
      issueId: updated.id,
      machineId: updated.machineId,
      category: updated.category,
      priority: updated.priority,
      title: updated.title,
      description: updated.description,
      status: updated.status,
      createdAt: updated.createdAt,
      updatedAt: updated.updatedAt,
      resolvedAt: updated.resolvedAt,
      reporter: updated.reporter,
      assignee: updated.assignedTo,
      resolvedBy: updated.resolvedBy
    });
  } catch (error) {
    next(error);
  }
});
