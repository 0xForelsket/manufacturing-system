import { MesExceptionStatus, Prisma, ShiftHandoverStatus } from "@prisma/client";
import { AppError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import {
  assertValidShiftWindow,
  parseHandoverTemplateEntries
} from "../../routes/mes/schemas.js";
import { createAuditEvent } from "../audit-service.js";
import {
  shiftHandoverDetailInclude,
  shiftHandoverEntryInclude,
  shiftHandoverSummaryInclude,
  shiftHandoverTemplateInclude
} from "../includes.js";

type ShiftHandoverTemplateRecord = Prisma.ShiftHandoverTemplateGetPayload<{
  include: typeof shiftHandoverTemplateInclude;
}>;

type ShiftHandoverSummaryRecord = Prisma.ShiftHandoverGetPayload<{
  include: typeof shiftHandoverSummaryInclude;
}>;

type ShiftHandoverDetailRecord = Prisma.ShiftHandoverGetPayload<{
  include: typeof shiftHandoverDetailInclude;
}>;

type ShiftHandoverEntryRecord = Prisma.ShiftHandoverEntryGetPayload<{
  include: typeof shiftHandoverEntryInclude;
}>;

export interface ListHandoverTemplatesInput {
  line: string;
  shiftCode?: "A" | "B" | "C";
  limit: number;
}

export function listHandoverTemplates(input: ListHandoverTemplatesInput): Promise<ShiftHandoverTemplateRecord[]> {
  return prisma.shiftHandoverTemplate.findMany({
    where: {
      line: input.line,
      shiftCode: input.shiftCode
    },
    orderBy: [{ shiftCode: "asc" }, { name: "asc" }],
    take: input.limit,
    include: shiftHandoverTemplateInclude
  });
}

export interface CreateHandoverTemplateInput {
  actorUserId: string;
  line: string;
  name: string;
  shiftCode: "A" | "B" | "C";
  durationMinutes: number;
  summaryTemplate?: string;
  entryTemplates?: Prisma.InputJsonValue;
}

export function createHandoverTemplate(input: CreateHandoverTemplateInput): Promise<ShiftHandoverTemplateRecord> {
  return prisma.$transaction(async (tx) => {
    const template = await tx.shiftHandoverTemplate.create({
      data: {
        line: input.line,
        name: input.name.trim(),
        shiftCode: input.shiftCode,
        durationMinutes: input.durationMinutes,
        summaryTemplate: input.summaryTemplate?.trim() || null,
        entryTemplates: input.entryTemplates ? input.entryTemplates : undefined,
        createdByUserId: input.actorUserId,
        updatedByUserId: input.actorUserId
      },
      include: shiftHandoverTemplateInclude
    });

    await createAuditEvent(tx, {
      actorUserId: input.actorUserId,
      action: "mes.handover_template_created",
      entityType: "shift_handover_template",
      entityId: template.id,
      metadata: {
        line: template.line,
        shiftCode: template.shiftCode,
        durationMinutes: template.durationMinutes
      }
    });

    return template;
  });
}

export interface UpdateHandoverTemplateInput {
  actorUserId: string;
  templateId: string;
  name?: string;
  shiftCode?: "A" | "B" | "C";
  durationMinutes?: number;
  summaryTemplate?: string | null;
  entryTemplates?: Prisma.InputJsonValue;
  assertLineAccess?: (line: string) => void;
}

export async function updateHandoverTemplate(input: UpdateHandoverTemplateInput): Promise<ShiftHandoverTemplateRecord> {
  const existing = await prisma.shiftHandoverTemplate.findUnique({
    where: {
      id: input.templateId
    }
  });

  if (!existing) {
    throw new AppError(404, "HANDOVER_TEMPLATE_NOT_FOUND", `Handover template ${input.templateId} not found`);
  }

  input.assertLineAccess?.(existing.line);

  return prisma.$transaction(async (tx) => {
    const template = await tx.shiftHandoverTemplate.update({
      where: {
        id: existing.id
      },
      data: {
        name: input.name === undefined ? undefined : input.name.trim(),
        shiftCode: input.shiftCode,
        durationMinutes: input.durationMinutes,
        summaryTemplate:
          input.summaryTemplate === undefined
            ? undefined
            : (input.summaryTemplate?.trim() || null),
        entryTemplates: input.entryTemplates ? input.entryTemplates : undefined,
        updatedByUserId: input.actorUserId
      },
      include: shiftHandoverTemplateInclude
    });

    await createAuditEvent(tx, {
      actorUserId: input.actorUserId,
      action: "mes.handover_template_updated",
      entityType: "shift_handover_template",
      entityId: template.id,
      metadata: {
        line: template.line,
        shiftCode: template.shiftCode,
        durationMinutes: template.durationMinutes
      }
    });

    return template;
  });
}

export interface DeleteHandoverTemplateInput {
  actorUserId: string;
  templateId: string;
  assertLineAccess?: (line: string) => void;
}

export async function deleteHandoverTemplate(input: DeleteHandoverTemplateInput): Promise<void> {
  const existing = await prisma.shiftHandoverTemplate.findUnique({
    where: {
      id: input.templateId
    }
  });

  if (!existing) {
    throw new AppError(404, "HANDOVER_TEMPLATE_NOT_FOUND", `Handover template ${input.templateId} not found`);
  }

  input.assertLineAccess?.(existing.line);

  await prisma.$transaction(async (tx) => {
    await tx.shiftHandoverTemplate.delete({
      where: {
        id: existing.id
      }
    });

    await createAuditEvent(tx, {
      actorUserId: input.actorUserId,
      action: "mes.handover_template_deleted",
      entityType: "shift_handover_template",
      entityId: existing.id,
      metadata: {
        line: existing.line,
        name: existing.name
      }
    });
  });
}

export interface CreateHandoverInput {
  actorUserId: string;
  line: string;
  shiftCode?: "A" | "B" | "C";
  startedAt?: Date;
  endedAt?: Date;
  summary?: string;
  templateId?: string;
}

export async function createHandover(input: CreateHandoverInput): Promise<ShiftHandoverSummaryRecord> {
  const template = input.templateId
    ? await prisma.shiftHandoverTemplate.findUnique({
      where: {
        id: input.templateId
      }
    })
    : null;

  if (input.templateId && !template) {
    throw new AppError(404, "HANDOVER_TEMPLATE_NOT_FOUND", `Handover template ${input.templateId} not found`);
  }

  if (template && template.line !== input.line) {
    throw new AppError(
      409,
      "HANDOVER_TEMPLATE_LINE_MISMATCH",
      `Handover template ${template.id} is assigned to ${template.line}, not ${input.line}`
    );
  }

  const startedAt = input.startedAt ?? new Date();
  const endedAt =
    input.endedAt ??
    (template ? new Date(startedAt.getTime() + template.durationMinutes * 60_000) : null);
  const shiftCode = input.shiftCode ?? template?.shiftCode;

  if (!shiftCode) {
    throw new AppError(422, "SHIFT_CODE_REQUIRED", "shiftCode is required when no template is provided");
  }

  if (!endedAt) {
    throw new AppError(422, "SHIFT_END_REQUIRED", "endedAt is required when no template is provided");
  }

  assertValidShiftWindow(startedAt, endedAt);

  const prefillEntries = template ? parseHandoverTemplateEntries(template.entryTemplates) : [];
  const summary = input.summary?.trim() || template?.summaryTemplate?.trim() || null;

  return prisma.$transaction(async (tx) => {
    const handover = await tx.shiftHandover.create({
      data: {
        line: input.line,
        shiftCode,
        startedAt,
        endedAt,
        summary,
        sourceTemplateId: template?.id ?? null,
        createdByUserId: input.actorUserId
      }
    });

    if (prefillEntries.length > 0) {
      await tx.shiftHandoverEntry.createMany({
        data: prefillEntries.map((entry) => ({
          handoverId: handover.id,
          line: handover.line,
          category: entry.category,
          priority: entry.priority,
          title: entry.title,
          details: entry.details,
          carriedForward: false,
          resolved: false,
          createdByUserId: input.actorUserId
        }))
      });
    }

    await createAuditEvent(tx, {
      actorUserId: input.actorUserId,
      action: "mes.handover_created",
      entityType: "shift_handover",
      entityId: handover.id,
      metadata: {
        line: handover.line,
        shiftCode: handover.shiftCode,
        startedAt: handover.startedAt,
        endedAt: handover.endedAt,
        sourceTemplateId: handover.sourceTemplateId,
        prefilledEntries: prefillEntries.length
      }
    });

    return tx.shiftHandover.findUniqueOrThrow({
      where: {
        id: handover.id
      },
      include: shiftHandoverSummaryInclude
    });
  });
}

export interface CurrentHandoverInput {
  line: string;
}

export function getCurrentHandover(input: CurrentHandoverInput): Promise<ShiftHandoverDetailRecord | null> {
  const now = new Date();

  return prisma.shiftHandover.findFirst({
    where: {
      line: input.line,
      startedAt: { lte: now },
      endedAt: { gte: now }
    },
    orderBy: [
      { status: "asc" },
      { startedAt: "desc" }
    ],
    include: shiftHandoverDetailInclude
  });
}

export interface ListHandoversInput {
  line: string;
  status?: ShiftHandoverStatus;
  limit: number;
}

export function listHandovers(input: ListHandoversInput): Promise<ShiftHandoverSummaryRecord[]> {
  return prisma.shiftHandover.findMany({
    where: {
      line: input.line,
      status: input.status
    },
    orderBy: {
      startedAt: "desc"
    },
    take: input.limit,
    include: shiftHandoverSummaryInclude
  });
}

export interface GetHandoverByIdInput {
  handoverId: string;
  assertLineAccess?: (line: string) => void;
}

export async function getHandoverById(input: GetHandoverByIdInput): Promise<ShiftHandoverDetailRecord> {
  const handover = await prisma.shiftHandover.findUnique({
    where: {
      id: input.handoverId
    },
    include: shiftHandoverDetailInclude
  });

  if (!handover) {
    throw new AppError(404, "HANDOVER_NOT_FOUND", `Handover ${input.handoverId} not found`);
  }

  input.assertLineAccess?.(handover.line);

  return handover;
}

export interface HandoverPrintSummaryInput {
  handoverId: string;
  assertLineAccess?: (line: string) => void;
}

export interface HandoverPrintSummaryResult {
  handover: ShiftHandoverDetailRecord;
  summary: {
    generatedAt: Date;
    totalEntries: number;
    unresolvedEntries: number;
    carriedForwardEntries: number;
    unresolvedExceptions: Array<{
      entryId: string;
      exceptionId: string | null;
      title: string;
      severity: string;
      status: MesExceptionStatus | "open";
      ageMinutes: number;
    }>;
  };
  printable: {
    title: string;
    line: string;
    shiftCode: string;
    startedAt: Date;
    endedAt: Date;
    signedOffAt: Date | null;
  };
}

export async function getHandoverPrintSummary(input: HandoverPrintSummaryInput): Promise<HandoverPrintSummaryResult> {
  const handover = await getHandoverById({
    handoverId: input.handoverId,
    assertLineAccess: input.assertLineAccess
  });

  const now = new Date();
  const unresolvedExceptions = handover.entries
    .filter(
      (entry) =>
        entry.exception &&
        (entry.exception.status === MesExceptionStatus.open ||
          entry.exception.status === MesExceptionStatus.acknowledged)
    )
    .map((entry) => {
      const ageMinutes = entry.exception
        ? Math.max(0, Math.round((now.getTime() - entry.exception.createdAt.getTime()) / 60_000))
        : 0;

      return {
        entryId: entry.id,
        exceptionId: entry.exception?.id ?? null,
        title: entry.exception?.title ?? entry.title,
        severity: entry.exception?.severity ?? entry.priority,
        status: entry.exception?.status ?? "open",
        ageMinutes
      };
    });

  const printableTitle = `${handover.line} Shift ${handover.shiftCode} Handover`;

  return {
    handover,
    summary: {
      generatedAt: now,
      totalEntries: handover.entries.length,
      unresolvedEntries: handover.entries.filter((entry) => !entry.resolved).length,
      carriedForwardEntries: handover.entries.filter((entry) => entry.carriedForward).length,
      unresolvedExceptions
    },
    printable: {
      title: printableTitle,
      line: handover.line,
      shiftCode: handover.shiftCode,
      startedAt: handover.startedAt,
      endedAt: handover.endedAt,
      signedOffAt: handover.signedOffAt
    }
  };
}

export interface CreateHandoverEntryInput {
  actorUserId: string;
  handoverId: string;
  category: string;
  priority: "low" | "medium" | "high" | "critical";
  title: string;
  details?: string;
  exceptionId?: string;
  carriedForward?: boolean;
  resolved?: boolean;
  assertLineAccess?: (line: string) => void;
}

export async function createHandoverEntry(input: CreateHandoverEntryInput): Promise<ShiftHandoverEntryRecord> {
  const handover = await prisma.shiftHandover.findUnique({
    where: {
      id: input.handoverId
    }
  });

  if (!handover) {
    throw new AppError(404, "HANDOVER_NOT_FOUND", `Handover ${input.handoverId} not found`);
  }

  input.assertLineAccess?.(handover.line);

  if (handover.status !== ShiftHandoverStatus.draft) {
    throw new AppError(409, "HANDOVER_LOCKED", "Handover is already signed off");
  }

  if (input.exceptionId) {
    const linked = await prisma.mesException.findUnique({
      where: {
        id: input.exceptionId
      },
      select: {
        line: true
      }
    });

    if (!linked) {
      throw new AppError(404, "MES_EXCEPTION_NOT_FOUND", `MES exception ${input.exceptionId} not found`);
    }

    if (linked.line !== handover.line) {
      throw new AppError(
        409,
        "MES_EXCEPTION_LINE_MISMATCH",
        `MES exception ${input.exceptionId} is assigned to ${linked.line}, not ${handover.line}`
      );
    }
  }

  return prisma.$transaction(async (tx) => {
    const entry = await tx.shiftHandoverEntry.create({
      data: {
        handoverId: handover.id,
        line: handover.line,
        category: input.category.trim().toLowerCase(),
        priority: input.priority,
        title: input.title.trim(),
        details: input.details?.trim() || null,
        exceptionId: input.exceptionId || null,
        carriedForward: input.carriedForward ?? false,
        resolved: input.resolved ?? false,
        createdByUserId: input.actorUserId
      },
      include: shiftHandoverEntryInclude
    });

    await createAuditEvent(tx, {
      actorUserId: input.actorUserId,
      action: "mes.handover_entry_added",
      entityType: "shift_handover_entry",
      entityId: entry.id,
      metadata: {
        handoverId: handover.id,
        line: handover.line,
        category: entry.category,
        priority: entry.priority,
        exceptionId: entry.exceptionId,
        carriedForward: entry.carriedForward
      }
    });

    return entry;
  });
}

export interface SignoffHandoverInput {
  actorUserId: string;
  handoverId: string;
  summary?: string;
  assertLineAccess?: (line: string) => void;
}

export async function signoffHandover(input: SignoffHandoverInput): Promise<ShiftHandoverDetailRecord> {
  const existing = await prisma.shiftHandover.findUnique({
    where: {
      id: input.handoverId
    }
  });

  if (!existing) {
    throw new AppError(404, "HANDOVER_NOT_FOUND", `Handover ${input.handoverId} not found`);
  }

  input.assertLineAccess?.(existing.line);

  if (existing.status !== ShiftHandoverStatus.draft) {
    throw new AppError(409, "HANDOVER_LOCKED", "Handover is already signed off");
  }

  return prisma.$transaction(async (tx) => {
    const unresolvedExceptions = await tx.mesException.findMany({
      where: {
        line: existing.line,
        status: {
          in: [MesExceptionStatus.open, MesExceptionStatus.acknowledged]
        }
      },
      select: {
        id: true,
        severity: true,
        title: true,
        description: true,
        status: true
      }
    });

    const existingExceptionEntries = await tx.shiftHandoverEntry.findMany({
      where: {
        handoverId: existing.id,
        exceptionId: {
          not: null
        }
      },
      select: {
        exceptionId: true
      }
    });

    const existingExceptionIds = new Set(
      existingExceptionEntries
        .map((entry) => entry.exceptionId)
        .filter((exceptionId): exceptionId is string => Boolean(exceptionId))
    );

    const carryForwardData = unresolvedExceptions
      .filter((exception) => !existingExceptionIds.has(exception.id))
      .map((exception) => ({
        handoverId: existing.id,
        line: existing.line,
        category: "exception",
        priority: exception.severity,
        title: exception.title,
        details: exception.description ?? `Auto carried forward (${exception.status}).`,
        exceptionId: exception.id,
        carriedForward: true,
        resolved: false,
        createdByUserId: input.actorUserId
      }));

    if (carryForwardData.length > 0) {
      await tx.shiftHandoverEntry.createMany({
        data: carryForwardData,
        skipDuplicates: true
      });
    }

    const next = await tx.shiftHandover.update({
      where: {
        id: existing.id
      },
      data: {
        status: ShiftHandoverStatus.signed_off,
        signedOffByUserId: input.actorUserId,
        signedOffAt: new Date(),
        summary: input.summary?.trim() || existing.summary
      },
      include: shiftHandoverDetailInclude
    });

    await createAuditEvent(tx, {
      actorUserId: input.actorUserId,
      action: "mes.handover_signed_off",
      entityType: "shift_handover",
      entityId: next.id,
      metadata: {
        line: next.line,
        shiftCode: next.shiftCode,
        signedOffAt: next.signedOffAt,
        carryForwardCount: carryForwardData.length
      }
    });

    return next;
  });
}
