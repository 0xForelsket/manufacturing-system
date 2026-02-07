import express, { Router } from "express";
import { InstructionVersionStatus, Prisma, ScopeType, SignatureMeaning, SignatureMethod } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { AppError } from "../lib/errors.js";
import { sha256 } from "../lib/hash.js";
import { boundedJsonObjectSchema } from "../lib/json-schema.js";
import { addDays, addMinutes } from "../lib/datetime.js";
import { createAuditEvent } from "../services/audit-service.js";
import { requirePermission } from "../middleware/rbac.js";
import { assertLineScope, requireAuthContext } from "../auth/permissions.js";
import { verifySecret } from "../auth/secret.js";
import { env } from "../config.js";
import { signatureReauthRateLimit } from "../middleware/rate-limit-policies.js";

export const getParamsSchema = z.object({
  instructionId: z.string().min(1)
});

export const versionParamsSchema = z.object({
  instructionId: z.string().min(1),
  version: z.coerce.number().int().positive()
});

export const listQuerySchema = z.object({
  line: z.string().min(1),
  machineId: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50)
});

export const signatureBodySchema = z.object({
  method: z.nativeEnum(SignatureMethod),
  credential: z.string().min(1),
  meaning: z.string().min(1),
  deviceId: z.string().min(1)
});

export const publishBodySchema = z.object({
  content: boundedJsonObjectSchema({ fieldName: "content", maxBytes: 262_144 }),
  assignRetraining: z.boolean().default(true),
  dueInDays: z.coerce.number().int().min(1).max(365).default(14),
  changeSummary: z.string().max(2_000).optional()
});

export const versionsListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20)
});

export const versionDiffQuerySchema = z.object({
  baseVersion: z.string().optional()
});

const meaningMap: Record<string, SignatureMeaning> = {
  AUTHOR: SignatureMeaning.AUTHOR,
  REVIEWER: SignatureMeaning.REVIEWER,
  APPROVER: SignatureMeaning.APPROVER,
  COMPLETED_BY: SignatureMeaning.COMPLETED_BY,
  VERIFIED_BY: SignatureMeaning.VERIFIED_BY,
  "Completed By": SignatureMeaning.COMPLETED_BY,
  "Verified By": SignatureMeaning.VERIFIED_BY,
  "Author": SignatureMeaning.AUTHOR,
  "Reviewer": SignatureMeaning.REVIEWER,
  "Approver": SignatureMeaning.APPROVER
};

function normalizeMeaning(input: string): SignatureMeaning {
  const mapped = meaningMap[input];
  if (!mapped) {
    throw new AppError(400, "INVALID_SIGNATURE_MEANING", `Unsupported signature meaning: ${input}`);
  }
  return mapped;
}

type InstructionDiffChangeType = "added" | "removed" | "changed";

interface InstructionDiffChange {
  path: string;
  type: InstructionDiffChangeType;
  before: unknown;
  after: unknown;
}

function collectJsonPaths(
  value: unknown,
  path: string,
  output: Map<string, unknown>
): void {
  if (Array.isArray(value)) {
    output.set(path || "$", value);
    for (let index = 0; index < value.length; index += 1) {
      collectJsonPaths(value[index], `${path}[${index}]`, output);
    }
    return;
  }

  if (value && typeof value === "object") {
    if (path) {
      output.set(path, value);
    } else {
      output.set("$", value);
    }

    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const childPath = path ? `${path}.${key}` : key;
      collectJsonPaths((value as Record<string, unknown>)[key], childPath, output);
    }
    return;
  }

  output.set(path || "$", value);
}

function isDeepEqual(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function diffInstructionContent(baseContent: unknown, targetContent: unknown): InstructionDiffChange[] {
  const basePaths = new Map<string, unknown>();
  const targetPaths = new Map<string, unknown>();

  collectJsonPaths(baseContent, "", basePaths);
  collectJsonPaths(targetContent, "", targetPaths);

  const allPaths = Array.from(new Set([...basePaths.keys(), ...targetPaths.keys()])).sort();
  const changes: InstructionDiffChange[] = [];

  for (const path of allPaths) {
    const hasBase = basePaths.has(path);
    const hasTarget = targetPaths.has(path);
    const before = basePaths.get(path);
    const after = targetPaths.get(path);

    if (!hasBase && hasTarget) {
      changes.push({ path, type: "added", before: null, after });
      continue;
    }

    if (hasBase && !hasTarget) {
      changes.push({ path, type: "removed", before, after: null });
      continue;
    }

    if (!isDeepEqual(before, after)) {
      changes.push({ path, type: "changed", before, after });
    }
  }

  return changes;
}

export const workInstructionRouter = Router();
const publishJsonParser = express.json({ limit: "512kb" });

workInstructionRouter.get("/work-instructions", requirePermission("work_instruction:read"), async (req, res, next) => {
  try {
    const query = listQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    if (query.machineId) {
      const machine = await prisma.machine.findUnique({
        where: { id: query.machineId }
      });

      if (!machine) {
        throw new AppError(404, "MACHINE_NOT_FOUND", `Machine ${query.machineId} not found`);
      }

      if (machine.line !== query.line) {
        throw new AppError(
          409,
          "MACHINE_LINE_MISMATCH",
          `Machine ${query.machineId} is assigned to ${machine.line}, not ${query.line}`
        );
      }
    }

    const items = await prisma.workInstruction.findMany({
      where: {
        machine: {
          line: query.line
        },
        machineId: query.machineId,
        versions: {
          some: {
            status: InstructionVersionStatus.published
          }
        }
      },
      orderBy: {
        createdAt: "desc"
      },
      take: query.limit,
      include: {
        machine: {
          select: {
            id: true,
            name: true,
            line: true
          }
        },
        versions: {
          where: {
            status: InstructionVersionStatus.published
          },
          orderBy: {
            version: "desc"
          },
          take: 1
        }
      }
    });

    res.status(200).json({
      items: items.flatMap((instruction) => {
        const publishedVersion = instruction.versions[0];
        if (!publishedVersion) {
          return [];
        }

        return [{
          instructionId: instruction.id,
          title: instruction.title,
          machine: instruction.machine,
          publishedVersion: {
            version: publishedVersion.version,
            publishedAt: publishedVersion.publishedAt,
            changeSummary: publishedVersion.changeSummary
          }
        }];
      })
    });
  } catch (error) {
    next(error);
  }
});

workInstructionRouter.get("/work-instructions/:instructionId", requirePermission("work_instruction:read"), async (req, res, next) => {
  try {
    const { instructionId } = getParamsSchema.parse(req.params);

    const instruction = await prisma.workInstruction.findUnique({
      where: { id: instructionId },
      include: {
        machine: true,
        versions: {
          where: { status: InstructionVersionStatus.published },
          orderBy: { version: "desc" },
          take: 1
        }
      }
    });

    if (!instruction) {
      throw new AppError(404, "INSTRUCTION_NOT_FOUND", `Instruction ${instructionId} not found`);
    }

    assertLineScope(req, instruction.machine.line);

    const publishedVersion = instruction.versions[0];
    if (!publishedVersion) {
      throw new AppError(409, "NO_PUBLISHED_VERSION", "Instruction has no published version");
    }

    res.json({
      instructionId: instruction.id,
      title: instruction.title,
      machineId: instruction.machineId,
      publishedVersion: {
        version: publishedVersion.version,
        content: publishedVersion.content,
        publishedAt: publishedVersion.publishedAt,
        changeSummary: publishedVersion.changeSummary
      },
      signatureRequirement: {
        required: true,
        meaning: "Completed By"
      }
    });
  } catch (error) {
    next(error);
  }
});

workInstructionRouter.get(
  "/work-instructions/:instructionId/versions",
  requirePermission("work_instruction:read"),
  async (req, res, next) => {
    try {
      const { instructionId } = getParamsSchema.parse(req.params);
      const query = versionsListQuerySchema.parse(req.query);

      const instruction = await prisma.workInstruction.findUnique({
        where: { id: instructionId },
        include: {
          machine: true,
          versions: {
            orderBy: { version: "desc" },
            take: query.limit
          }
        }
      });

      if (!instruction) {
        throw new AppError(404, "INSTRUCTION_NOT_FOUND", `Instruction ${instructionId} not found`);
      }

      assertLineScope(req, instruction.machine.line);

      res.status(200).json({
        instructionId: instruction.id,
        line: instruction.machine.line,
        items: instruction.versions.map((version) => ({
          version: version.version,
          status: version.status,
          publishedAt: version.publishedAt,
          createdAt: version.createdAt,
          changeSummary: version.changeSummary
        }))
      });
    } catch (error) {
      next(error);
    }
  }
);

workInstructionRouter.get(
  "/work-instructions/:instructionId/versions/:version/diff",
  requirePermission("work_instruction:read"),
  async (req, res, next) => {
    try {
      const { instructionId, version: targetVersionNumber } = versionParamsSchema.parse(req.params);
      const query = versionDiffQuerySchema.parse(req.query);

      const instruction = await prisma.workInstruction.findUnique({
        where: { id: instructionId },
        include: {
          machine: true,
          versions: {
            orderBy: { version: "desc" }
          }
        }
      });

      if (!instruction) {
        throw new AppError(404, "INSTRUCTION_NOT_FOUND", `Instruction ${instructionId} not found`);
      }

      assertLineScope(req, instruction.machine.line);

      const targetVersion = instruction.versions.find((version) => version.version === targetVersionNumber);
      if (!targetVersion) {
        throw new AppError(
          404,
          "INSTRUCTION_VERSION_NOT_FOUND",
          `Instruction ${instructionId} version ${targetVersionNumber} not found`
        );
      }

      let baseVersionNumber: number;
      if (!query.baseVersion || query.baseVersion === "previous") {
        baseVersionNumber = targetVersionNumber - 1;
      } else {
        const parsedBaseVersion = Number.parseInt(query.baseVersion, 10);
        if (!Number.isFinite(parsedBaseVersion) || parsedBaseVersion <= 0) {
          throw new AppError(
            422,
            "INVALID_BASE_VERSION",
            "baseVersion must be \"previous\" or a positive version number"
          );
        }
        baseVersionNumber = parsedBaseVersion;
      }

      const baseVersion = instruction.versions.find((version) => version.version === baseVersionNumber);
      if (!baseVersion) {
        throw new AppError(
          404,
          "BASE_VERSION_NOT_FOUND",
          `Instruction ${instructionId} base version ${baseVersionNumber} not found`
        );
      }

      const changes = diffInstructionContent(baseVersion.content, targetVersion.content);

      res.status(200).json({
        instructionId: instruction.id,
        baseVersion: {
          version: baseVersion.version,
          status: baseVersion.status,
          publishedAt: baseVersion.publishedAt
        },
        targetVersion: {
          version: targetVersion.version,
          status: targetVersion.status,
          publishedAt: targetVersion.publishedAt
        },
        summary: {
          changedPaths: changes.length
        },
        changes
      });
    } catch (error) {
      next(error);
    }
  }
);

workInstructionRouter.post(
  "/work-instructions/:instructionId/publish",
  publishJsonParser,
  requirePermission("work_instruction:manage"),
  async (req, res, next) => {
    try {
      const auth = requireAuthContext(req);
      const { instructionId } = getParamsSchema.parse(req.params);
      const body = publishBodySchema.parse(req.body);

      const instruction = await prisma.workInstruction.findUnique({
        where: { id: instructionId },
        include: {
          machine: true,
          versions: {
            orderBy: { version: "desc" },
            take: 1
          }
        }
      });

      if (!instruction) {
        throw new AppError(404, "INSTRUCTION_NOT_FOUND", `Instruction ${instructionId} not found`);
      }

      assertLineScope(req, instruction.machine.line);

      const nextVersionNumber = (instruction.versions[0]?.version ?? 0) + 1;
      const dueAt = addDays(new Date(), body.dueInDays);
      const normalizedContent = body.content;
      const previousPublishedVersion = instruction.versions.find((version) => version.status === InstructionVersionStatus.published);
      const precomputedDiff = previousPublishedVersion
        ? diffInstructionContent(previousPublishedVersion.content, normalizedContent)
        : diffInstructionContent({}, normalizedContent);
      const normalizedChangeSummary = body.changeSummary?.trim() || null;

      const published = await prisma.$transaction(async (tx) => {
        const archiveResult = await tx.instructionVersion.updateMany({
          where: {
            workInstructionId: instruction.id,
            status: InstructionVersionStatus.published
          },
          data: {
            status: InstructionVersionStatus.archived
          }
        });

        const version = await tx.instructionVersion.create({
          data: {
            workInstructionId: instruction.id,
            version: nextVersionNumber,
            status: InstructionVersionStatus.published,
            content: normalizedContent as Prisma.InputJsonValue,
            changeSummary: normalizedChangeSummary,
            publishedAt: new Date(),
            approvedById: auth.user.id
          }
        });

        let skillId: string | null = null;
        let assignmentsCreated = 0;

        if (body.assignRetraining) {
          let retrainingSkill = await tx.skill.findFirst({
            where: {
              sourceInstructionId: instruction.id
            }
          });

          if (!retrainingSkill) {
            retrainingSkill = await tx.skill.create({
              data: {
                key: `wi_${instruction.id}_retraining`,
                name: `${instruction.title} Retraining`,
                description: `Retraining assignments generated on republish for ${instruction.title}.`,
                line: instruction.machine.line,
                active: true,
                retrainingOnPublish: true,
                sourceInstructionId: instruction.id,
                createdByUserId: auth.user.id
              }
            });
          } else if (!retrainingSkill.retrainingOnPublish) {
            retrainingSkill = await tx.skill.update({
              where: { id: retrainingSkill.id },
              data: { retrainingOnPublish: true }
            });
          }

          const scopedUsers = await tx.userScope.findMany({
            where: {
              scopeType: ScopeType.line,
              scopeValue: instruction.machine.line,
              user: {
                role: {
                  in: ["operator", "supervisor", "department_manager"]
                }
              }
            },
            select: {
              userId: true
            }
          });

          const assigneeUserIds = Array.from(new Set(scopedUsers.map((entry) => entry.userId)));

          if (assigneeUserIds.length > 0) {
            const result = await tx.skillAssignment.createMany({
              data: assigneeUserIds.map((assigneeUserId) => ({
                skillId: retrainingSkill.id,
                assigneeUserId,
                assignedByUserId: auth.user.id,
                line: instruction.machine.line,
                dueAt,
                triggeredByInstructionVersionId: version.id,
                note: `Retraining required after ${instruction.title} publish v${nextVersionNumber}.`
              })),
              skipDuplicates: true
            });

            assignmentsCreated = result.count;
          }

          skillId = retrainingSkill.id;
        }

        await createAuditEvent(tx, {
          actorUserId: auth.user.id,
          action: "work_instruction.published",
          entityType: "work_instruction",
          entityId: instruction.id,
          metadata: {
            instructionVersionId: version.id,
            version: version.version,
            line: instruction.machine.line,
            archivedVersions: archiveResult.count,
            changeSummary: normalizedChangeSummary,
            changedPaths: precomputedDiff.length
          }
        });

        if (body.assignRetraining && skillId) {
          await createAuditEvent(tx, {
            actorUserId: auth.user.id,
            action: "skill.retraining_assigned",
            entityType: "skill",
            entityId: skillId,
            metadata: {
              instructionId: instruction.id,
              instructionVersionId: version.id,
              version: version.version,
              line: instruction.machine.line,
              dueAt,
              assignmentsCreated
            }
          });
        }

        return {
          versionId: version.id,
          version: version.version,
          publishedAt: version.publishedAt,
          changeSummary: version.changeSummary,
          archivedVersions: archiveResult.count,
          diffSummary: {
            baseVersion: previousPublishedVersion?.version ?? null,
            targetVersion: version.version,
            changedPaths: precomputedDiff.length
          },
          retraining: {
            enabled: body.assignRetraining,
            dueAt: body.assignRetraining ? dueAt : null,
            assignmentsCreated,
            skillId
          }
        };
      });

      res.status(201).json({
        instructionId: instruction.id,
        ...published
      });
    } catch (error) {
      next(error);
    }
  }
);

workInstructionRouter.post(
  "/work-instructions/:instructionId/signatures",
  requirePermission("signature:create"),
  signatureReauthRateLimit,
  async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { instructionId } = getParamsSchema.parse(req.params);
    const body = signatureBodySchema.parse(req.body);
    const meaning = normalizeMeaning(body.meaning);

    const [currentUser, instruction] = await Promise.all([
      prisma.user.findUnique({
        where: { id: auth.user.id },
        select: {
          authSecret: true,
          signatureFailedAttempts: true,
          signatureLockedUntil: true
        }
      }),
      prisma.workInstruction.findUnique({
        where: { id: instructionId },
        include: {
          machine: true,
          versions: {
            where: { status: InstructionVersionStatus.published },
            orderBy: { version: "desc" },
            take: 1
          }
        }
      })
    ]);

    if (!currentUser) {
      throw new AppError(401, "REAUTH_FAILED", "Signature re-authentication failed");
    }

    if (currentUser.signatureLockedUntil && currentUser.signatureLockedUntil > new Date()) {
      throw new AppError(423, "SIGNATURE_REAUTH_LOCKED", "Signature re-authentication is temporarily locked");
    }

    const credentialsValid = await verifySecret(body.credential, currentUser.authSecret);
    if (!credentialsValid) {
      const nextAttempts = currentUser.signatureFailedAttempts + 1;
      const reachedThreshold = nextAttempts >= env.AUTH_SIGNATURE_MAX_ATTEMPTS;
      const lockedUntil = reachedThreshold ? addMinutes(new Date(), env.AUTH_SIGNATURE_LOCKOUT_MINUTES) : null;

      await prisma.user.update({
        where: { id: auth.user.id },
        data: {
          signatureFailedAttempts: reachedThreshold ? 0 : nextAttempts,
          signatureLockedUntil: lockedUntil
        }
      });

      await createAuditEvent(prisma, {
        actorUserId: auth.user.id,
        action: "signature.reauth_failed",
        entityType: "work_instruction",
        entityId: instructionId,
        metadata: {
          failedAttempts: nextAttempts,
          lockedUntil: lockedUntil?.toISOString() ?? null
        }
      });

      throw new AppError(401, "REAUTH_FAILED", "Signature re-authentication failed");
    }

    if (!instruction) {
      throw new AppError(404, "INSTRUCTION_NOT_FOUND", `Instruction ${instructionId} not found`);
    }

    if (currentUser.signatureFailedAttempts > 0 || currentUser.signatureLockedUntil) {
      await prisma.user.update({
        where: { id: auth.user.id },
        data: {
          signatureFailedAttempts: 0,
          signatureLockedUntil: null
        }
      });
    }

    const publishedVersion = instruction.versions[0];
    if (!publishedVersion) {
      throw new AppError(409, "NO_PUBLISHED_VERSION", "Instruction has no published version");
    }

    assertLineScope(req, instruction.machine.line);

    const contentHash = sha256(JSON.stringify(publishedVersion.content));

    const signature = await prisma.$transaction(async (tx) => {
      const created = await tx.eSignature.create({
        data: {
          userId: auth.user.id,
          documentType: "work_instruction",
          documentId: instruction.id,
          documentVersion: publishedVersion.version,
          meaning,
          method: body.method,
          ipAddress: req.ip ?? "unknown",
          deviceId: body.deviceId,
          contentHash,
          metadata: {
            instructionVersionId: publishedVersion.id,
            line: instruction.machineId
          }
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "signature.created",
        entityType: "work_instruction",
        entityId: instruction.id,
        metadata: {
          signatureId: created.id,
          documentVersion: publishedVersion.version,
          meaning: created.meaning
        }
      });

      return created;
    });

    res.status(201).json({
      signatureId: signature.id,
      documentType: signature.documentType,
      documentId: signature.documentId,
      documentVersion: signature.documentVersion,
      meaning: signature.meaning,
      signedAt: signature.signedAt
    });
  } catch (error) {
    next(error);
  }
});
