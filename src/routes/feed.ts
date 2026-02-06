import { FeedPostType, ScopeType } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { assertLineScope, requireAuthContext } from "../auth/permissions.js";
import { AppError } from "../lib/errors.js";
import { prisma } from "../lib/prisma.js";
import { requirePermission } from "../middleware/rbac.js";
import { createAuditEvent } from "../services/audit-service.js";

const feedListQuerySchema = z.object({
  line: z.string().min(1).optional(),
  machineId: z.string().min(1).optional(),
  type: z.nativeEnum(FeedPostType).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50)
});

const feedCreateBodySchema = z.object({
  type: z.nativeEnum(FeedPostType),
  line: z.string().min(1),
  machineId: z.string().min(1).optional(),
  title: z.string().min(1),
  message: z.string().min(1),
  operationId: z.string().uuid().optional()
});

export const feedRouter = Router();

feedRouter.get("/feed", requirePermission("feed:read"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const query = feedListQuerySchema.parse(req.query);

    if (query.line) {
      assertLineScope(req, query.line);
    }

    let machineLine: string | undefined;
    if (query.machineId) {
      const machine = await prisma.machine.findUnique({
        where: { id: query.machineId }
      });

      if (!machine) {
        throw new AppError(404, "MACHINE_NOT_FOUND", `Machine ${query.machineId} not found`);
      }

      machineLine = machine.line;
      assertLineScope(req, machineLine);

      if (query.line && query.line !== machineLine) {
        throw new AppError(409, "MACHINE_LINE_MISMATCH", `Machine ${query.machineId} is assigned to ${machineLine}, not ${query.line}`);
      }
    }

    const isPrivileged = auth.user.role === "plant_admin" || auth.user.role === "system_admin";
    const hasSiteScope = auth.scopes.some(
      (scope) => scope.scopeType === ScopeType.site && (scope.scopeValue === "*" || scope.scopeValue === "main")
    );
    const scopedLines = Array.from(
      new Set(auth.scopes.filter((scope) => scope.scopeType === ScopeType.line).map((scope) => scope.scopeValue))
    );

    let lineFilter: string | { in: string[] } | undefined = query.line ?? machineLine;
    if (!lineFilter && !isPrivileged && !hasSiteScope) {
      if (scopedLines.length === 0) {
        throw new AppError(403, "FORBIDDEN", "No line scope is available for feed access");
      }
      lineFilter = { in: scopedLines };
    }

    const items = await prisma.feedPost.findMany({
      where: {
        line: lineFilter,
        machineId: query.machineId,
        type: query.type
      },
      orderBy: { createdAt: "desc" },
      take: query.limit,
      include: {
        author: {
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
        postId: item.id,
        type: item.type,
        line: item.line,
        machineId: item.machineId,
        title: item.title,
        message: item.message,
        createdAt: item.createdAt,
        author: item.author
      }))
    });
  } catch (error) {
    next(error);
  }
});

feedRouter.post("/feed", requirePermission("feed:create"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = feedCreateBodySchema.parse(req.body);

    if (body.operationId) {
      const replayed = await prisma.feedPost.findUnique({
        where: { operationId: body.operationId },
        include: {
          author: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          }
        }
      });

      if (replayed) {
        assertLineScope(req, replayed.line);
        res.status(200).json({
          postId: replayed.id,
          type: replayed.type,
          line: replayed.line,
          machineId: replayed.machineId,
          title: replayed.title,
          message: replayed.message,
          createdAt: replayed.createdAt,
          author: replayed.author,
          operationReplayed: true
        });
        return;
      }
    }

    assertLineScope(req, body.line);

    if (body.machineId) {
      const machine = await prisma.machine.findUnique({
        where: { id: body.machineId }
      });

      if (!machine) {
        throw new AppError(404, "MACHINE_NOT_FOUND", `Machine ${body.machineId} not found`);
      }

      if (machine.line !== body.line) {
        throw new AppError(409, "MACHINE_LINE_MISMATCH", `Machine ${body.machineId} is assigned to ${machine.line}, not ${body.line}`);
      }
    }

    const created = await prisma.$transaction(async (tx) => {
      const post = await tx.feedPost.create({
        data: {
          authorUserId: auth.user.id,
          type: body.type,
          line: body.line,
          machineId: body.machineId,
          title: body.title,
          message: body.message,
          operationId: body.operationId
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "feed.post_created",
        entityType: "feed_post",
        entityId: post.id,
        metadata: {
          type: post.type,
          line: post.line,
          machineId: post.machineId
        }
      });

      return post;
    });

    res.status(201).json({
      postId: created.id,
      type: created.type,
      line: created.line,
      machineId: created.machineId,
      title: created.title,
      message: created.message,
      createdAt: created.createdAt,
      author: {
        id: auth.user.id,
        displayName: auth.user.displayName,
        email: auth.user.email
      }
    });
  } catch (error) {
    next(error);
  }
});
