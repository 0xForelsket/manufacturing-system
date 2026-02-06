import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { requirePermission } from "../middleware/rbac.js";
import { assertLineScope } from "../auth/permissions.js";
import { AppError } from "../lib/errors.js";

const querySchema = z.object({
  entityType: z.string().min(1),
  entityId: z.string().min(1),
  action: z.string().optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  limit: z.coerce.number().int().min(1).max(500).default(50)
});

export const auditRouter = Router();

async function resolveLineForEntity(entityType: string, entityId: string): Promise<string> {
  if (entityType === "work_instruction") {
    const instruction = await prisma.workInstruction.findUnique({
      where: { id: entityId },
      include: { machine: true }
    });

    if (!instruction) {
      throw new AppError(404, "ENTITY_NOT_FOUND", `Work instruction ${entityId} not found`);
    }

    return instruction.machine.line;
  }

  if (entityType === "issue") {
    const issue = await prisma.issue.findUnique({
      where: { id: entityId },
      include: { machine: true }
    });

    if (!issue) {
      throw new AppError(404, "ENTITY_NOT_FOUND", `Issue ${entityId} not found`);
    }

    return issue.machine.line;
  }

  if (entityType === "form_submission") {
    const submission = await prisma.formSubmission.findUnique({
      where: { id: entityId },
      include: { machine: true }
    });

    if (!submission) {
      throw new AppError(404, "ENTITY_NOT_FOUND", `Form submission ${entityId} not found`);
    }

    return submission.machine.line;
  }

  if (entityType === "feed_post") {
    const post = await prisma.feedPost.findUnique({
      where: { id: entityId }
    });

    if (!post) {
      throw new AppError(404, "ENTITY_NOT_FOUND", `Feed post ${entityId} not found`);
    }

    return post.line;
  }

  throw new AppError(400, "UNSUPPORTED_ENTITY_TYPE", `Audit lookup for entity type ${entityType} is not supported`);
}

auditRouter.get("/audit-events", requirePermission("audit:read"), async (req, res, next) => {
  try {
    const query = querySchema.parse(req.query);
    const line = await resolveLineForEntity(query.entityType, query.entityId);
    assertLineScope(req, line);

    const items = await prisma.auditEvent.findMany({
      where: {
        entityType: query.entityType,
        entityId: query.entityId,
        action: query.action,
        occurredAt: {
          gte: query.from ? new Date(query.from) : undefined,
          lte: query.to ? new Date(query.to) : undefined
        }
      },
      orderBy: { occurredAt: "desc" },
      take: query.limit
    });

    res.json({ items });
  } catch (error) {
    next(error);
  }
});
