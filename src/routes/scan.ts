import { AssetType, InstructionVersionStatus } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { assertAssetScope } from "../auth/permissions.js";
import { AppError } from "../lib/errors.js";
import { prisma } from "../lib/prisma.js";
import { requirePermission } from "../middleware/rbac.js";

const paramsSchema = z.object({
  assetType: z.nativeEnum(AssetType),
  assetId: z.string().min(1)
});

const codeParamsSchema = z.object({
  codeValue: z.string().min(1)
});

async function resolveMachineContext(assetType: AssetType, machineId: string) {
  if (assetType !== AssetType.machine) {
    throw new AppError(404, "ASSET_NOT_FOUND", `Unsupported asset type ${assetType} in thin slice`);
  }

  const machine = await prisma.machine.findUnique({
    where: { id: machineId },
    include: {
      instructions: {
        include: {
          versions: {
            where: { status: InstructionVersionStatus.published },
            orderBy: { version: "desc" },
            take: 1
          }
        }
      }
    }
  });

  if (!machine) {
    throw new AppError(404, "ASSET_NOT_FOUND", `Asset ${assetType}:${machineId} not found`);
  }

  return machine;
}

export const scanRouter = Router();

scanRouter.get("/scan/code/:codeValue", requirePermission("scan:read"), async (req, res, next) => {
  try {
    const params = codeParamsSchema.parse(req.params);
    const code = await prisma.assetCode.findUnique({
      where: { codeValue: params.codeValue }
    });

    if (!code) {
      throw new AppError(404, "ASSET_CODE_NOT_FOUND", `Asset code ${params.codeValue} not found`);
    }

    const machine = await resolveMachineContext(code.assetType, code.assetId);
    assertAssetScope(req, machine.id, machine.line);

    const instructions = machine.instructions
      .filter((instruction) => instruction.versions.length > 0)
      .map((instruction) => {
        const published = instruction.versions[0];
        return {
          instructionId: instruction.id,
          title: instruction.title,
          version: published.version,
          status: published.status
        };
      });

    res.json({
      asset: {
        type: code.assetType,
        id: machine.id,
        name: machine.name,
        line: machine.line
      },
      codeValue: code.codeValue,
      instructions,
      quickActions: ["report_issue", "start_checklist"]
    });
  } catch (error) {
    next(error);
  }
});

scanRouter.get("/scan/:assetType/:assetId", requirePermission("scan:read"), async (req, res, next) => {
  try {
    const params = paramsSchema.parse(req.params);
    const machine = await resolveMachineContext(params.assetType, params.assetId);
    assertAssetScope(req, machine.id, machine.line);

    const instructions = machine.instructions
      .filter((instruction) => instruction.versions.length > 0)
      .map((instruction) => {
        const published = instruction.versions[0];
        return {
          instructionId: instruction.id,
          title: instruction.title,
          version: published.version,
          status: published.status
        };
      });

    res.json({
      asset: {
        type: params.assetType,
        id: machine.id,
        name: machine.name,
        line: machine.line
      },
      instructions,
      quickActions: ["report_issue", "start_checklist"]
    });
  } catch (error) {
    next(error);
  }
});
