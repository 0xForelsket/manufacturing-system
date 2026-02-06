import { Router } from "express";
import { InstructionVersionStatus, ScopeType, SignatureMeaning, SignatureMethod } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { AppError } from "../lib/errors.js";
import { sha256 } from "../lib/hash.js";
import { createAuditEvent } from "../services/audit-service.js";
import { requirePermission } from "../middleware/rbac.js";
import { assertLineScope, requireAuthContext } from "../auth/permissions.js";
import { verifySecret } from "../auth/secret.js";
import { env } from "../config.js";
import { signatureReauthRateLimit } from "../middleware/rate-limit-policies.js";

const getParamsSchema = z.object({
  instructionId: z.string().min(1)
});

const listQuerySchema = z.object({
  line: z.string().min(1),
  machineId: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50)
});

const signatureBodySchema = z.object({
  method: z.nativeEnum(SignatureMethod),
  credential: z.string().min(1),
  meaning: z.string().min(1),
  deviceId: z.string().min(1)
});

const publishBodySchema = z.object({
  content: z.unknown(),
  assignRetraining: z.boolean().default(true),
  dueInDays: z.coerce.number().int().min(1).max(365).default(14)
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

function addMinutes(base: Date, minutes: number): Date {
  return new Date(base.getTime() + minutes * 60 * 1000);
}

function addDays(base: Date, days: number): Date {
  return new Date(base.getTime() + days * 24 * 60 * 60 * 1000);
}

export const workInstructionRouter = Router();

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
            publishedAt: publishedVersion.publishedAt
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
        publishedAt: publishedVersion.publishedAt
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

workInstructionRouter.post(
  "/work-instructions/:instructionId/publish",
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
            content: body.content as object,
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
            archivedVersions: archiveResult.count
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
          archivedVersions: archiveResult.count,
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
