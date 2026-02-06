import { HuddleCardStatus, IssueStatus, ScopeType } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { assertLineScope, requireAuthContext } from "../auth/permissions.js";
import { AppError } from "../lib/errors.js";
import { prisma } from "../lib/prisma.js";
import { requirePermission } from "../middleware/rbac.js";
import { createAuditEvent } from "../services/audit-service.js";

const queryBooleanSchema = z.preprocess((value) => {
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true" || normalized === "1") {
      return true;
    }
    if (normalized === "false" || normalized === "0" || normalized === "") {
      return false;
    }
  }
  return value;
}, z.boolean());

const boardQuerySchema = z.object({
  line: z.string().min(1),
  includeDone: queryBooleanSchema.optional().default(false),
  blockerLimit: z.coerce.number().int().min(1).max(200).default(100),
  issueLimit: z.coerce.number().int().min(1).max(100).default(25),
  helpLimit: z.coerce.number().int().min(1).max(100).default(25)
});

const cardParamsSchema = z.object({
  cardId: z.string().min(1)
});

const cardCreateBodySchema = z.object({
  line: z.string().min(1),
  title: z.string().min(1).max(200),
  description: z.string().max(2_000).optional(),
  status: z.nativeEnum(HuddleCardStatus).optional(),
  ownerUserId: z.string().min(1).optional(),
  dueAt: z.coerce.date().optional()
});

const cardUpdateBodySchema = z.object({
  title: z.string().min(1).max(200).optional(),
  description: z.string().max(2_000).nullable().optional(),
  status: z.nativeEnum(HuddleCardStatus).optional(),
  ownerUserId: z.string().min(1).nullable().optional(),
  dueAt: z.coerce.date().nullable().optional()
});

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

function mapCard(card: {
  id: string;
  line: string;
  title: string;
  description: string | null;
  status: HuddleCardStatus;
  dueAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  owner: { id: string; displayName: string; email: string } | null;
  createdBy: { id: string; displayName: string; email: string };
}) {
  return {
    cardId: card.id,
    line: card.line,
    title: card.title,
    description: card.description,
    status: card.status,
    dueAt: card.dueAt,
    createdAt: card.createdAt,
    updatedAt: card.updatedAt,
    owner: card.owner,
    createdBy: card.createdBy
  };
}

export const huddleRouter = Router();

huddleRouter.get("/huddle/board", requirePermission("huddle:read"), async (req, res, next) => {
  try {
    const query = boardQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    const [cards, issues, callsForHelp, usersInLine] = await Promise.all([
      prisma.huddleCard.findMany({
        where: {
          line: query.line,
          status: query.includeDone ? undefined : { not: HuddleCardStatus.done }
        },
        orderBy: [{ dueAt: "asc" }, { createdAt: "desc" }],
        take: query.blockerLimit,
        include: {
          owner: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          }
        }
      }),
      prisma.issue.findMany({
        where: {
          status: {
            in: [IssueStatus.open, IssueStatus.in_progress]
          },
          machine: {
            line: query.line
          }
        },
        orderBy: [{ createdAt: "desc" }],
        take: query.issueLimit,
        include: {
          machine: {
            select: {
              id: true,
              name: true
            }
          },
          assignedTo: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          reporter: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          }
        }
      }),
      prisma.feedPost.findMany({
        where: {
          line: query.line,
          type: "call_for_help"
        },
        orderBy: [{ createdAt: "desc" }],
        take: query.helpLimit,
        include: {
          author: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          }
        }
      }),
      prisma.userScope.findMany({
        where: {
          scopeType: ScopeType.line,
          scopeValue: query.line
        },
        select: {
          user: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          }
        }
      })
    ]);

    const lineUsers = Array.from(new Map(usersInLine.map((item) => [item.user.id, item.user])).values());

    const now = Date.now();
    const overdueBlockers = cards.filter(
      (card) => card.status !== HuddleCardStatus.done && card.dueAt && card.dueAt.getTime() < now
    ).length;

    res.status(200).json({
      line: query.line,
      users: lineUsers,
      blockers: cards.map(mapCard),
      openIssues: issues.map((item) => ({
        issueId: item.id,
        machineId: item.machineId,
        machineName: item.machine.name,
        title: item.title,
        status: item.status,
        priority: item.priority,
        createdAt: item.createdAt,
        assignee: item.assignedTo,
        reporter: item.reporter
      })),
      callsForHelp: callsForHelp.map((item) => ({
        postId: item.id,
        line: item.line,
        machineId: item.machineId,
        title: item.title,
        message: item.message,
        createdAt: item.createdAt,
        author: item.author
      })),
      summary: {
        openBlockers: cards.filter((card) => card.status === HuddleCardStatus.open).length,
        inProgressBlockers: cards.filter((card) => card.status === HuddleCardStatus.in_progress).length,
        blockedBlockers: cards.filter((card) => card.status === HuddleCardStatus.blocked).length,
        overdueBlockers,
        openIssues: issues.length,
        callsForHelp: callsForHelp.length
      }
    });
  } catch (error) {
    next(error);
  }
});

huddleRouter.post("/huddle/cards", requirePermission("huddle:create"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = cardCreateBodySchema.parse(req.body);

    assertLineScope(req, body.line);

    if (body.ownerUserId) {
      const ownerEligible = await isUserEligibleForLine(body.ownerUserId, body.line);
      if (!ownerEligible) {
        throw new AppError(409, "OWNER_OUT_OF_SCOPE", `Owner ${body.ownerUserId} does not have access to ${body.line}`);
      }
    }

    const created = await prisma.$transaction(async (tx) => {
      const card = await tx.huddleCard.create({
        data: {
          line: body.line,
          title: body.title.trim(),
          description: body.description?.trim(),
          status: body.status ?? HuddleCardStatus.open,
          dueAt: body.dueAt,
          ownerUserId: body.ownerUserId,
          createdByUserId: auth.user.id
        },
        include: {
          owner: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          createdBy: {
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
        action: "huddle.card_created",
        entityType: "huddle_card",
        entityId: card.id,
        metadata: {
          line: card.line,
          status: card.status,
          dueAt: card.dueAt,
          ownerUserId: card.ownerUserId
        }
      });

      return card;
    });

    res.status(201).json(mapCard(created));
  } catch (error) {
    next(error);
  }
});

huddleRouter.patch("/huddle/cards/:cardId", requirePermission("huddle:update"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { cardId } = cardParamsSchema.parse(req.params);
    const body = cardUpdateBodySchema.parse(req.body);

    const existing = await prisma.huddleCard.findUnique({
      where: { id: cardId },
      include: {
        owner: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        createdBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        }
      }
    });

    if (!existing) {
      throw new AppError(404, "HUDDLE_CARD_NOT_FOUND", `Huddle card ${cardId} not found`);
    }

    assertLineScope(req, existing.line);

    if (body.ownerUserId) {
      const ownerEligible = await isUserEligibleForLine(body.ownerUserId, existing.line);
      if (!ownerEligible) {
        throw new AppError(409, "OWNER_OUT_OF_SCOPE", `Owner ${body.ownerUserId} does not have access to ${existing.line}`);
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      const card = await tx.huddleCard.update({
        where: { id: cardId },
        data: {
          title: body.title?.trim(),
          description: body.description === undefined ? undefined : body.description?.trim() ?? null,
          status: body.status,
          dueAt: body.dueAt === undefined ? undefined : body.dueAt,
          ownerUserId: body.ownerUserId === undefined ? undefined : body.ownerUserId
        },
        include: {
          owner: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          createdBy: {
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
        action: "huddle.card_updated",
        entityType: "huddle_card",
        entityId: card.id,
        metadata: {
          line: card.line,
          fromStatus: existing.status,
          toStatus: card.status,
          dueAt: card.dueAt,
          ownerUserId: card.ownerUserId
        }
      });

      return card;
    });

    res.status(200).json(mapCard(updated));
  } catch (error) {
    next(error);
  }
});
