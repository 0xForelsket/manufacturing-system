import { FormFieldType, FormTemplateStatus, Prisma } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { assertLineScope, requireAuthContext } from "../auth/permissions.js";
import { AppError } from "../lib/errors.js";
import { prisma } from "../lib/prisma.js";
import { requirePermission } from "../middleware/rbac.js";
import { createAuditEvent } from "../services/audit-service.js";

const formsListQuerySchema = z.object({
  machineId: z.string().min(1),
  status: z.nativeEnum(FormTemplateStatus).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25)
});

const formSubmissionParamsSchema = z.object({
  templateId: z.string().min(1)
});

const formSubmissionBodySchema = z.object({
  machineId: z.string().min(1),
  operationId: z.string().uuid().optional(),
  values: z
    .array(
      z.object({
        key: z.string().min(1),
        value: z.unknown()
      })
    )
    .min(1)
});

function parseSelectOptions(options: Prisma.JsonValue | null): string[] {
  if (!Array.isArray(options) || options.some((item) => typeof item !== "string")) {
    return [];
  }

  return options as string[];
}

function isMissingValue(value: unknown): boolean {
  if (value === null || value === undefined) {
    return true;
  }

  if (typeof value === "string") {
    return value.trim().length === 0;
  }

  return false;
}

function validateFieldValue(field: { key: string; type: FormFieldType; options: Prisma.JsonValue | null }, value: unknown): void {
  if (field.type === FormFieldType.text) {
    if (typeof value !== "string") {
      throw new AppError(422, "INVALID_FIELD_VALUE", `Field ${field.key} expects a text value`);
    }
    return;
  }

  if (field.type === FormFieldType.number) {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new AppError(422, "INVALID_FIELD_VALUE", `Field ${field.key} expects a numeric value`);
    }
    return;
  }

  if (field.type === FormFieldType.boolean) {
    if (typeof value !== "boolean") {
      throw new AppError(422, "INVALID_FIELD_VALUE", `Field ${field.key} expects a boolean value`);
    }
    return;
  }

  if (field.type === FormFieldType.select) {
    if (typeof value !== "string") {
      throw new AppError(422, "INVALID_FIELD_VALUE", `Field ${field.key} expects an option value`);
    }

    const options = parseSelectOptions(field.options);
    if (options.length === 0 || !options.includes(value)) {
      throw new AppError(422, "INVALID_FIELD_VALUE", `Field ${field.key} has an unsupported option`);
    }
  }
}

export const formsRouter = Router();

formsRouter.get("/forms", requirePermission("form:read"), async (req, res, next) => {
  try {
    const query = formsListQuerySchema.parse(req.query);
    const machine = await prisma.machine.findUnique({
      where: { id: query.machineId }
    });

    if (!machine) {
      throw new AppError(404, "MACHINE_NOT_FOUND", `Machine ${query.machineId} not found`);
    }

    assertLineScope(req, machine.line);

    const templates = await prisma.formTemplate.findMany({
      where: {
        machineId: query.machineId,
        status: query.status
      },
      orderBy: { createdAt: "desc" },
      take: query.limit,
      include: {
        fields: {
          orderBy: { order: "asc" }
        },
        submissions: {
          orderBy: { createdAt: "desc" },
          take: 1,
          include: {
            submittedBy: {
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

    res.status(200).json({
      items: templates.map((template) => {
        const latestSubmission = template.submissions[0];
        return {
          templateId: template.id,
          machineId: template.machineId,
          title: template.title,
          description: template.description,
          status: template.status,
          createdAt: template.createdAt,
          fields: template.fields.map((field) => ({
            fieldId: field.id,
            key: field.key,
            label: field.label,
            type: field.type,
            required: field.required,
            order: field.order,
            options: parseSelectOptions(field.options)
          })),
          latestSubmission: latestSubmission
            ? {
                submissionId: latestSubmission.id,
                status: latestSubmission.status,
                createdAt: latestSubmission.createdAt,
                submittedBy: latestSubmission.submittedBy
              }
            : null
        };
      })
    });
  } catch (error) {
    next(error);
  }
});

formsRouter.post("/forms/:templateId/submissions", requirePermission("form:create"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const params = formSubmissionParamsSchema.parse(req.params);
    const body = formSubmissionBodySchema.parse(req.body);

    if (body.operationId) {
      const replayed = await prisma.formSubmission.findUnique({
        where: { operationId: body.operationId }
      });

      if (replayed) {
        res.status(200).json({
          submissionId: replayed.id,
          templateId: replayed.templateId,
          machineId: replayed.machineId,
          status: replayed.status,
          createdAt: replayed.createdAt,
          valuesStored: 0,
          operationReplayed: true
        });
        return;
      }
    }

    const template = await prisma.formTemplate.findUnique({
      where: { id: params.templateId },
      include: {
        machine: true,
        fields: {
          orderBy: { order: "asc" }
        }
      }
    });

    if (!template || template.status !== FormTemplateStatus.active) {
      throw new AppError(404, "FORM_TEMPLATE_NOT_FOUND", `Form template ${params.templateId} not found`);
    }

    if (template.machineId !== body.machineId) {
      throw new AppError(409, "MACHINE_MISMATCH", `Template ${params.templateId} is not configured for machine ${body.machineId}`);
    }

    assertLineScope(req, template.machine.line);

    const fieldByKey = new Map(template.fields.map((field) => [field.key, field]));
    const submittedValuesByKey = new Map<string, unknown>();

    for (const entry of body.values) {
      if (!fieldByKey.has(entry.key)) {
        throw new AppError(422, "UNKNOWN_FIELD_KEY", `Unknown field key ${entry.key}`);
      }

      if (submittedValuesByKey.has(entry.key)) {
        throw new AppError(422, "DUPLICATE_FIELD_VALUE", `Field ${entry.key} was submitted multiple times`);
      }

      submittedValuesByKey.set(entry.key, entry.value);
    }

    for (const field of template.fields) {
      const submittedValue = submittedValuesByKey.get(field.key);
      if (field.required && isMissingValue(submittedValue)) {
        throw new AppError(422, "MISSING_REQUIRED_FIELD", `Field ${field.key} is required`);
      }

      if (submittedValue !== undefined) {
        validateFieldValue(field, submittedValue);
      }
    }

    const valuesToStore = Array.from(submittedValuesByKey.entries()).map(([key, value]) => ({
      fieldId: fieldByKey.get(key)!.id,
      value: value as Prisma.InputJsonValue
    }));

    const submission = await prisma.$transaction(async (tx) => {
      const created = await tx.formSubmission.create({
        data: {
          templateId: template.id,
          machineId: template.machineId,
          submittedByUserId: auth.user.id,
          operationId: body.operationId,
          status: "submitted"
        }
      });

      if (valuesToStore.length > 0) {
        await tx.formSubmissionValue.createMany({
          data: valuesToStore.map((entry) => ({
            submissionId: created.id,
            fieldId: entry.fieldId,
            value: entry.value
          }))
        });
      }

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "form.submission_created",
        entityType: "form_submission",
        entityId: created.id,
        metadata: {
          templateId: template.id,
          machineId: template.machineId,
          valuesStored: valuesToStore.length
        }
      });

      return created;
    });

    res.status(201).json({
      submissionId: submission.id,
      templateId: submission.templateId,
      machineId: submission.machineId,
      status: submission.status,
      createdAt: submission.createdAt,
      valuesStored: valuesToStore.length,
      operationReplayed: false
    });
  } catch (error) {
    next(error);
  }
});
