import { Prisma, SkillAssignmentStatus, ScopeType } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { assertLineScope, hasPermission, requireAuthContext } from "../auth/permissions.js";
import { AppError } from "../lib/errors.js";
import { decodeCursorToken, encodeCursorToken } from "../lib/cursor.js";
import { prisma } from "../lib/prisma.js";
import { requirePermission } from "../middleware/rbac.js";
import { createAuditEvent } from "../services/audit-service.js";
import { skillAssignmentInclude } from "../services/includes.js";

export const skillListQuerySchema = z.object({
  line: z.string().min(1),
  active: z.coerce.boolean().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50)
});

export const skillCreateBodySchema = z.object({
  key: z
    .string()
    .min(3)
    .max(64)
    .regex(/^[a-z0-9_:-]+$/i, "Key must contain only letters, numbers, underscore, colon, or hyphen"),
  name: z.string().min(1).max(120),
  description: z.string().max(1000).optional(),
  line: z.string().min(1),
  active: z.boolean().optional()
});

export const skillAssignmentListQuerySchema = z.object({
  line: z.string().min(1),
  userId: z.string().min(1).optional(),
  status: z.nativeEnum(SkillAssignmentStatus).optional(),
  dueBefore: z.coerce.date().optional(),
  dueAfter: z.coerce.date().optional(),
  sort: z.enum(["dueAt", "createdAt"]).default("createdAt"),
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100)
});

export const skillAssignmentCursorSchema = z.object({
  createdAt: z.string().datetime(),
  assignmentId: z.string().min(1)
});

export const skillAssignmentCreateBodySchema = z.object({
  skillId: z.string().min(1),
  assigneeUserId: z.string().min(1),
  line: z.string().min(1),
  dueAt: z.coerce.date().optional(),
  note: z.string().max(1000).optional()
});

export const skillAssignmentStatusBodySchema = z.object({
  status: z.nativeEnum(SkillAssignmentStatus),
  note: z.string().max(1000).optional()
});

export const skillMatrixQuerySchema = z.object({
  line: z.string().min(1),
  includeInactive: z.coerce.boolean().default(false)
});

const privilegedRoles = new Set(["plant_admin", "system_admin"]);

function isPrivilegedRole(role: string): boolean {
  return privilegedRoles.has(role);
}

function mapSkill(skill: {
  id: string;
  key: string;
  name: string;
  description: string | null;
  line: string;
  active: boolean;
  createdAt: Date;
  createdBy: { id: string; email: string; displayName: string };
}) {
  return {
    skillId: skill.id,
    key: skill.key,
    name: skill.name,
    description: skill.description,
    line: skill.line,
    active: skill.active,
    createdAt: skill.createdAt,
    createdBy: skill.createdBy
  };
}

function mapAssignment(assignment: {
  id: string;
  line: string;
  status: SkillAssignmentStatus;
  dueAt: Date | null;
  completedAt: Date | null;
  note: string | null;
  createdAt: Date;
  updatedAt: Date;
  triggeredByInstructionVersionId: string | null;
  skill: { id: string; key: string; name: string; description: string | null; active: boolean };
  assignee: { id: string; email: string; displayName: string };
  assignedBy: { id: string; email: string; displayName: string };
  completedBy: { id: string; email: string; displayName: string } | null;
}) {
  return {
    assignmentId: assignment.id,
    line: assignment.line,
    status: assignment.status,
    dueAt: assignment.dueAt,
    completedAt: assignment.completedAt,
    note: assignment.note,
    assignedAt: assignment.createdAt,
    updatedAt: assignment.updatedAt,
    triggeredByInstructionVersionId: assignment.triggeredByInstructionVersionId,
    skill: {
      skillId: assignment.skill.id,
      key: assignment.skill.key,
      name: assignment.skill.name,
      description: assignment.skill.description,
      active: assignment.skill.active
    },
    assignee: assignment.assignee,
    assignedBy: assignment.assignedBy,
    completedBy: assignment.completedBy
  };
}

async function userHasLineAccess(userId: string, line: string, role: string): Promise<boolean> {
  if (isPrivilegedRole(role)) {
    return true;
  }

  const scopedCount = await prisma.userScope.count({
    where: {
      userId,
      OR: [
        { scopeType: ScopeType.line, scopeValue: line },
        { scopeType: ScopeType.site, scopeValue: "*" },
        { scopeType: ScopeType.site, scopeValue: "main" }
      ]
    }
  });

  return scopedCount > 0;
}

function isStatusTransitionAllowed(fromStatus: SkillAssignmentStatus, toStatus: SkillAssignmentStatus): boolean {
  if (fromStatus === toStatus) {
    return true;
  }

  if (fromStatus === SkillAssignmentStatus.assigned) {
    return toStatus === SkillAssignmentStatus.in_progress || toStatus === SkillAssignmentStatus.completed;
  }

  if (fromStatus === SkillAssignmentStatus.in_progress) {
    return toStatus === SkillAssignmentStatus.completed;
  }

  return false;
}

export const skillsRouter = Router();

skillsRouter.get("/skills", requirePermission("skill:read"), async (req, res, next) => {
  try {
    const query = skillListQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    const items = await prisma.skill.findMany({
      where: {
        line: query.line,
        active: query.active
      },
      orderBy: [{ name: "asc" }],
      take: query.limit,
      include: {
        createdBy: {
          select: {
            id: true,
            email: true,
            displayName: true
          }
        }
      }
    });

    res.status(200).json({
      items: items.map(mapSkill)
    });
  } catch (error) {
    next(error);
  }
});

skillsRouter.post("/skills", requirePermission("skill:manage"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = skillCreateBodySchema.parse(req.body);
    const normalizedKey = body.key.trim().toLowerCase();

    assertLineScope(req, body.line);

    const created = await prisma.$transaction(async (tx) => {
      const skill = await tx.skill.create({
        data: {
          key: normalizedKey,
          name: body.name.trim(),
          description: body.description?.trim(),
          line: body.line,
          active: body.active ?? true,
          createdByUserId: auth.user.id
        },
        include: {
          createdBy: {
            select: {
              id: true,
              email: true,
              displayName: true
            }
          }
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "skill.created",
        entityType: "skill",
        entityId: skill.id,
        metadata: {
          key: skill.key,
          line: skill.line,
          active: skill.active
        }
      });

      return skill;
    });

    res.status(201).json(mapSkill(created));
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      next(new AppError(409, "SKILL_KEY_CONFLICT", "Skill key already exists"));
      return;
    }

    next(error);
  }
});

skillsRouter.get("/skills/assignments", requirePermission("skill:read"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const query = skillAssignmentListQuerySchema.parse(req.query);
    const canManageSkills = hasPermission(auth, "skill:manage");

    assertLineScope(req, query.line);

    let assigneeUserId = query.userId;
    if (!canManageSkills) {
      if (query.userId && query.userId !== auth.user.id) {
        throw new AppError(403, "FORBIDDEN", "Operators can only view their own skill assignments");
      }
      assigneeUserId = auth.user.id;
    }

    const dueAtFilter = query.dueBefore || query.dueAfter
      ? {
          ...(query.dueBefore ? { lte: query.dueBefore } : {}),
          ...(query.dueAfter ? { gte: query.dueAfter } : {})
        }
      : undefined;

    if (query.sort === "dueAt" && query.cursor) {
      throw new AppError(400, "CURSOR_SORT_NOT_SUPPORTED", "Cursor pagination is only supported when sort=createdAt");
    }

    const cursor = query.cursor
      ? decodeCursorToken(query.cursor, skillAssignmentCursorSchema)
      : null;

    const take = query.limit + 1;

    const orderBy = query.sort === "dueAt"
      ? [{ dueAt: "asc" as const }, { createdAt: "desc" as const }]
      : [{ createdAt: "desc" as const }, { id: "desc" as const }];

    const items = await prisma.skillAssignment.findMany({
      where: {
        AND: [
          {
            line: query.line,
            assigneeUserId,
            status: query.status,
            dueAt: dueAtFilter
          },
          cursor
            ? {
              OR: [
                {
                  createdAt: {
                    lt: new Date(cursor.createdAt)
                  }
                },
                {
                  createdAt: new Date(cursor.createdAt),
                  id: {
                    lt: cursor.assignmentId
                  }
                }
              ]
            }
            : {}
        ]
      },
      orderBy,
      take,
      include: skillAssignmentInclude
    });

    const hasMore = items.length > query.limit;
    const sliced = hasMore ? items.slice(0, query.limit) : items;
    const last = sliced[sliced.length - 1];
    const nextCursor = hasMore && query.sort === "createdAt" && last
      ? encodeCursorToken({
        createdAt: last.createdAt.toISOString(),
        assignmentId: last.id
      })
      : null;

    res.status(200).json({
      items: sliced.map(mapAssignment),
      page: {
        hasMore,
        nextCursor
      }
    });
  } catch (error) {
    next(error);
  }
});

skillsRouter.post("/skills/assignments", requirePermission("skill:manage"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = skillAssignmentCreateBodySchema.parse(req.body);

    assertLineScope(req, body.line);

    const [skill, assignee] = await Promise.all([
      prisma.skill.findUnique({
        where: { id: body.skillId }
      }),
      prisma.user.findUnique({
        where: { id: body.assigneeUserId },
        select: {
          id: true,
          email: true,
          displayName: true,
          role: true
        }
      })
    ]);

    if (!skill) {
      throw new AppError(404, "SKILL_NOT_FOUND", `Skill ${body.skillId} not found`);
    }

    if (skill.line !== body.line) {
      throw new AppError(409, "SKILL_LINE_MISMATCH", `Skill ${body.skillId} is assigned to ${skill.line}, not ${body.line}`);
    }

    if (!assignee) {
      throw new AppError(404, "ASSIGNEE_NOT_FOUND", `Assignee ${body.assigneeUserId} not found`);
    }

    const assigneeInScope = await userHasLineAccess(assignee.id, body.line, assignee.role);
    if (!assigneeInScope) {
      throw new AppError(409, "ASSIGNEE_OUT_OF_SCOPE", `Assignee ${assignee.id} does not have access to ${body.line}`);
    }

    const created = await prisma.$transaction(async (tx) => {
      const assignment = await tx.skillAssignment.create({
        data: {
          skillId: body.skillId,
          assigneeUserId: assignee.id,
          assignedByUserId: auth.user.id,
          line: body.line,
          dueAt: body.dueAt,
          note: body.note?.trim()
        },
        include: {
          skill: {
            select: {
              id: true,
              key: true,
              name: true,
              description: true,
              active: true
            }
          },
          assignee: {
            select: {
              id: true,
              email: true,
              displayName: true
            }
          },
          assignedBy: {
            select: {
              id: true,
              email: true,
              displayName: true
            }
          },
          completedBy: {
            select: {
              id: true,
              email: true,
              displayName: true
            }
          }
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "skill.assignment_created",
        entityType: "skill_assignment",
        entityId: assignment.id,
        metadata: {
          line: assignment.line,
          skillId: assignment.skillId,
          assigneeUserId: assignment.assigneeUserId,
          dueAt: assignment.dueAt
        }
      });

      return assignment;
    });

    res.status(201).json(mapAssignment(created));
  } catch (error) {
    next(error);
  }
});

skillsRouter.patch("/skills/assignments/:assignmentId/status", async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const canManageSkills = hasPermission(auth, "skill:manage");
    const canUpdateOwnSkills = hasPermission(auth, "skill:update_self");

    if (!canManageSkills && !canUpdateOwnSkills) {
      throw new AppError(403, "FORBIDDEN", "Missing permission to update skills assignments");
    }

    const assignmentId = z.string().min(1).parse(req.params.assignmentId);
    const body = skillAssignmentStatusBodySchema.parse(req.body);

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.skillAssignment.findUnique({
        where: { id: assignmentId },
        include: {
          skill: {
            select: {
              id: true,
              key: true,
              name: true,
              description: true,
              active: true
            }
          },
          assignee: {
            select: {
              id: true,
              email: true,
              displayName: true
            }
          },
          assignedBy: {
            select: {
              id: true,
              email: true,
              displayName: true
            }
          },
          completedBy: {
            select: {
              id: true,
              email: true,
              displayName: true
            }
          }
        }
      });

      if (!existing) {
        throw new AppError(404, "ASSIGNMENT_NOT_FOUND", `Assignment ${assignmentId} not found`);
      }

      assertLineScope(req, existing.line);

      const isOwnAssignment = existing.assigneeUserId === auth.user.id;
      if (!canManageSkills && (!canUpdateOwnSkills || !isOwnAssignment)) {
        throw new AppError(403, "FORBIDDEN", "You can only update your own skill assignments");
      }

      if (!isStatusTransitionAllowed(existing.status, body.status)) {
        throw new AppError(
          409,
          "INVALID_STATUS_TRANSITION",
          `Cannot transition assignment from ${existing.status} to ${body.status}`
        );
      }

      const updateData: Prisma.SkillAssignmentUpdateInput = {
        status: body.status
      };
      if (body.note !== undefined) {
        updateData.note = body.note.trim();
      }

      if (body.status === SkillAssignmentStatus.completed && !existing.completedAt) {
        updateData.completedAt = new Date();
        updateData.completedBy = { connect: { id: auth.user.id } };
      }

      const assignment = await tx.skillAssignment.update({
        where: { id: assignmentId },
        data: updateData,
        include: {
          skill: {
            select: {
              id: true,
              key: true,
              name: true,
              description: true,
              active: true
            }
          },
          assignee: {
            select: {
              id: true,
              email: true,
              displayName: true
            }
          },
          assignedBy: {
            select: {
              id: true,
              email: true,
              displayName: true
            }
          },
          completedBy: {
            select: {
              id: true,
              email: true,
              displayName: true
            }
          }
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "skill.assignment_status_updated",
        entityType: "skill_assignment",
        entityId: assignment.id,
        metadata: {
          line: assignment.line,
          fromStatus: existing.status,
          toStatus: assignment.status,
          note: assignment.note
        }
      });

      return assignment;
    });

    res.status(200).json(mapAssignment(updated));
  } catch (error) {
    next(error);
  }
});

skillsRouter.get("/skills/matrix", requirePermission("skill:read"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const query = skillMatrixQuerySchema.parse(req.query);
    const canManageSkills = hasPermission(auth, "skill:manage");

    assertLineScope(req, query.line);

    const [skills, assignments, scopedUsers] = await Promise.all([
      prisma.skill.findMany({
        where: {
          line: query.line,
          active: query.includeInactive ? undefined : true
        },
        orderBy: [{ name: "asc" }],
        select: {
          id: true,
          key: true,
          name: true,
          description: true,
          active: true
        }
      }),
      prisma.skillAssignment.findMany({
        where: {
          line: query.line,
          assigneeUserId: canManageSkills ? undefined : auth.user.id
        },
        orderBy: [{ createdAt: "desc" }],
        select: {
          id: true,
          skillId: true,
          assigneeUserId: true,
          status: true,
          dueAt: true,
          completedAt: true,
          createdAt: true
        }
      }),
      canManageSkills
        ? prisma.userScope.findMany({
            where: {
              scopeType: ScopeType.line,
              scopeValue: query.line
            },
            select: {
              user: {
                select: {
                  id: true,
                  email: true,
                  displayName: true
                }
              }
            }
          })
        : Promise.resolve([])
    ]);

    const users = canManageSkills
      ? Array.from(new Map(scopedUsers.map((entry) => [entry.user.id, entry.user])).values())
      : [
          {
            id: auth.user.id,
            email: auth.user.email,
            displayName: auth.user.displayName
          }
        ];

    const latestByCell = new Map<string, (typeof assignments)[number]>();
    for (const assignment of assignments) {
      const key = `${assignment.assigneeUserId}:${assignment.skillId}`;
      if (!latestByCell.has(key)) {
        latestByCell.set(key, assignment);
      }
    }

    const cells = Array.from(latestByCell.values()).map((cell) => ({
      assignmentId: cell.id,
      userId: cell.assigneeUserId,
      skillId: cell.skillId,
      status: cell.status,
      dueAt: cell.dueAt,
      completedAt: cell.completedAt,
      assignedAt: cell.createdAt
    }));

    const summary = users.map((user) => {
      const userCells = cells.filter((cell) => cell.userId === user.id);
      return {
        userId: user.id,
        assigned: userCells.filter((cell) => cell.status === SkillAssignmentStatus.assigned).length,
        inProgress: userCells.filter((cell) => cell.status === SkillAssignmentStatus.in_progress).length,
        completed: userCells.filter((cell) => cell.status === SkillAssignmentStatus.completed).length
      };
    });

    res.status(200).json({
      line: query.line,
      skills: skills.map((skill) => ({
        skillId: skill.id,
        key: skill.key,
        name: skill.name,
        description: skill.description,
        active: skill.active
      })),
      users,
      cells,
      summary
    });
  } catch (error) {
    next(error);
  }
});
