import { MesExceptionStatus, Prisma } from "@prisma/client";
import { encodeCursorToken } from "../../lib/cursor.js";
import { AppError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { createAuditEvent } from "../audit-service.js";
import {
  exceptionEscalationEventInclude,
  exceptionEscalationPolicyInclude,
  mesExceptionInclude
} from "../includes.js";
import {
  DEFAULT_EXCEPTION_ESCALATION_POLICY,
  normalizeEscalationRoles
} from "../mes-exception-escalation-service.js";

export type MesExceptionSort = "createdAt" | "updatedAt" | "severity" | "ackDueAt" | "resolveDueAt";

type MesExceptionWithInclude = Prisma.MesExceptionGetPayload<{
  include: typeof mesExceptionInclude;
}>;

type ExceptionEscalationPolicyWithInclude = Prisma.ExceptionEscalationPolicyGetPayload<{
  include: typeof exceptionEscalationPolicyInclude;
}>;

type ExceptionEscalationEventWithInclude = Prisma.ExceptionEscalationEventGetPayload<{
  include: typeof exceptionEscalationEventInclude;
}>;

const validMesExceptionTransitions: Record<MesExceptionStatus, MesExceptionStatus[]> = {
  open: ["acknowledged", "resolved"],
  acknowledged: ["resolved"],
  resolved: []
};

const exceptionSeverityRank: Record<string, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1
};

function canTransitionStatus<T extends string>(from: T, to: T, transitions: Record<T, T[]>): boolean {
  if (from === to) {
    return true;
  }
  return transitions[from].includes(to);
}

function compareExceptionSeverity(left: string, right: string): number {
  return (exceptionSeverityRank[right] ?? 0) - (exceptionSeverityRank[left] ?? 0);
}

export interface MesExceptionCursorAnchor {
  createdAt: string;
  exceptionId: string;
}

export interface MesExceptionListFilter {
  line: string;
  status?: MesExceptionStatus;
  machineId?: string;
  workOrderId?: string;
  ownerUserId?: string;
  includeSnoozed: boolean;
  search?: string;
  cursor?: MesExceptionCursorAnchor | null;
}

export function buildMesExceptionListWhere(
  filter: MesExceptionListFilter,
  now: Date = new Date()
): Prisma.MesExceptionWhereInput {
  const clauses: Prisma.MesExceptionWhereInput[] = [{ line: filter.line }];

  if (filter.status) {
    clauses.push({ status: filter.status });
  }
  if (filter.machineId) {
    clauses.push({ machineId: filter.machineId });
  }
  if (filter.workOrderId) {
    clauses.push({ workOrderId: filter.workOrderId });
  }
  if (filter.ownerUserId) {
    clauses.push({ ownerUserId: filter.ownerUserId });
  }
  if (!filter.includeSnoozed) {
    clauses.push({
      OR: [{ snoozedUntil: null }, { snoozedUntil: { lte: now } }]
    });
  }

  const search = filter.search?.trim();
  if (search) {
    clauses.push({
      OR: [
        { title: { contains: search, mode: "insensitive" } },
        { description: { contains: search, mode: "insensitive" } },
        { type: { contains: search, mode: "insensitive" } }
      ]
    });
  }

  if (filter.cursor) {
    const cursorCreatedAt = new Date(filter.cursor.createdAt);
    clauses.push({
      OR: [{ createdAt: { lt: cursorCreatedAt } }, { createdAt: cursorCreatedAt, id: { lt: filter.cursor.exceptionId } }]
    });
  }

  return {
    AND: clauses
  };
}

export function buildMesExceptionOrderBy(
  sort: MesExceptionSort
): Prisma.MesExceptionOrderByWithRelationInput | Array<Prisma.MesExceptionOrderByWithRelationInput> {
  if (sort === "updatedAt") {
    return [{ updatedAt: "desc" }, { id: "desc" }];
  }
  if (sort === "ackDueAt") {
    return [{ ackDueAt: "asc" }, { createdAt: "desc" }, { id: "desc" }];
  }
  if (sort === "resolveDueAt") {
    return [{ resolveDueAt: "asc" }, { createdAt: "desc" }, { id: "desc" }];
  }
  return [{ createdAt: "desc" }, { id: "desc" }];
}

export function buildMesExceptionTake(sort: MesExceptionSort, limit: number): number {
  return sort === "createdAt" ? limit + 1 : limit;
}

export interface CreateMesExceptionInput {
  actorUserId: string;
  line: string;
  machineId?: string;
  workOrderId?: string;
  type: string;
  severity: string;
  title: string;
  description?: string;
  assertMachineLine?: (machineId: string, line: string) => Promise<void>;
}

export async function createMesException(input: CreateMesExceptionInput): Promise<MesExceptionWithInclude> {
  if (input.machineId) {
    await input.assertMachineLine?.(input.machineId, input.line);
  }

  if (input.workOrderId) {
    const workOrder = await prisma.workOrder.findUnique({
      where: { id: input.workOrderId },
      select: {
        line: true
      }
    });
    if (!workOrder) {
      throw new AppError(404, "WORK_ORDER_NOT_FOUND", `Work order ${input.workOrderId} not found`);
    }
    if (workOrder.line !== input.line) {
      throw new AppError(409, "WORK_ORDER_LINE_MISMATCH", `Work order ${input.workOrderId} is assigned to ${workOrder.line}, not ${input.line}`);
    }
  }

  const policy = await prisma.exceptionEscalationPolicy.findUnique({
    where: {
      line: input.line
    },
    select: {
      id: true,
      acknowledgeWithinMinutes: true,
      resolveWithinMinutes: true
    }
  });

  const now = new Date();
  const acknowledgeWithinMinutes = policy?.acknowledgeWithinMinutes ?? DEFAULT_EXCEPTION_ESCALATION_POLICY.acknowledgeWithinMinutes;
  const resolveWithinMinutes = policy?.resolveWithinMinutes ?? DEFAULT_EXCEPTION_ESCALATION_POLICY.resolveWithinMinutes;
  const ackDueAt = new Date(now.getTime() + acknowledgeWithinMinutes * 60 * 1000);
  const resolveDueAt = new Date(now.getTime() + resolveWithinMinutes * 60 * 1000);

  return prisma.$transaction(async (tx) => {
    const mesException = await tx.mesException.create({
      data: {
        line: input.line,
        machineId: input.machineId,
        workOrderId: input.workOrderId,
        type: input.type.trim().toLowerCase(),
        severity: input.severity,
        title: input.title.trim(),
        description: input.description?.trim(),
        raisedByUserId: input.actorUserId,
        ackDueAt,
        resolveDueAt
      },
      include: mesExceptionInclude
    });

    await createAuditEvent(tx, {
      actorUserId: input.actorUserId,
      action: "mes.exception_created",
      entityType: "mes_exception",
      entityId: mesException.id,
      metadata: {
        line: mesException.line,
        machineId: mesException.machineId,
        workOrderId: mesException.workOrderId,
        type: mesException.type,
        severity: mesException.severity,
        ackDueAt: mesException.ackDueAt,
        resolveDueAt: mesException.resolveDueAt,
        escalationPolicyId: policy?.id ?? null
      }
    });

    return mesException;
  });
}

export interface ListMesExceptionsInput {
  line: string;
  status?: MesExceptionStatus;
  machineId?: string;
  workOrderId?: string;
  ownerUserId?: string;
  includeSnoozed: boolean;
  search?: string;
  sort: MesExceptionSort;
  limit: number;
  cursor?: MesExceptionCursorAnchor | null;
  assertMachineLine?: (machineId: string, line: string) => Promise<void>;
}

export interface ListMesExceptionsResult {
  items: MesExceptionWithInclude[];
  page: {
    hasMore: boolean;
    nextCursor: string | null;
  };
}

export async function listMesExceptions(input: ListMesExceptionsInput): Promise<ListMesExceptionsResult> {
  if (input.machineId) {
    await input.assertMachineLine?.(input.machineId, input.line);
  }

  const where = buildMesExceptionListWhere({
    line: input.line,
    status: input.status,
    machineId: input.machineId,
    workOrderId: input.workOrderId,
    ownerUserId: input.ownerUserId,
    includeSnoozed: input.includeSnoozed,
    search: input.search,
    cursor: input.cursor
  });
  const orderBy = buildMesExceptionOrderBy(input.sort);
  const take = buildMesExceptionTake(input.sort, input.limit);

  let items = await prisma.mesException.findMany({
    where,
    orderBy,
    take,
    include: mesExceptionInclude
  });

  if (input.sort === "severity") {
    items = items
      .slice()
      .sort((left, right) => compareExceptionSeverity(left.severity, right.severity) || right.createdAt.getTime() - left.createdAt.getTime());
  }

  const hasMore = input.sort === "createdAt" && items.length > input.limit;
  const sliced = hasMore ? items.slice(0, input.limit) : items;
  const last = sliced[sliced.length - 1];
  const nextCursor = hasMore && last
    ? encodeCursorToken({
      createdAt: last.createdAt.toISOString(),
      exceptionId: last.id
    })
    : null;

  return {
    items: sliced,
    page: {
      hasMore,
      nextCursor
    }
  };
}

export interface AcknowledgeMesExceptionInput {
  actorUserId: string;
  exceptionId: string;
  acknowledgementNote?: string;
  assertLineAccess?: (line: string) => void;
}

export async function acknowledgeMesException(input: AcknowledgeMesExceptionInput): Promise<MesExceptionWithInclude> {
  const existing = await prisma.mesException.findUnique({
    where: { id: input.exceptionId }
  });

  if (!existing) {
    throw new AppError(404, "MES_EXCEPTION_NOT_FOUND", `MES exception ${input.exceptionId} not found`);
  }

  input.assertLineAccess?.(existing.line);

  if (!canTransitionStatus(existing.status, MesExceptionStatus.acknowledged, validMesExceptionTransitions)) {
    throw new AppError(409, "INVALID_MES_EXCEPTION_STATUS_TRANSITION", `Cannot transition ${existing.status} -> acknowledged`);
  }

  return prisma.$transaction(async (tx) => {
    const next = await tx.mesException.update({
      where: { id: existing.id },
      data: {
        status: MesExceptionStatus.acknowledged,
        acknowledgedAt: new Date(),
        acknowledgedByUserId: input.actorUserId,
        acknowledgementNote:
          input.acknowledgementNote === undefined
            ? existing.acknowledgementNote
            : (input.acknowledgementNote.trim() || null)
      },
      include: mesExceptionInclude
    });

    await createAuditEvent(tx, {
      actorUserId: input.actorUserId,
      action: "mes.exception_acknowledged",
      entityType: "mes_exception",
      entityId: next.id,
      metadata: {
        fromStatus: existing.status,
        toStatus: next.status,
        acknowledgementNote: next.acknowledgementNote
      }
    });

    return next;
  });
}

export interface ResolveMesExceptionInput {
  actorUserId: string;
  exceptionId: string;
  resolutionNote: string;
  assertLineAccess?: (line: string) => void;
}

export async function resolveMesException(input: ResolveMesExceptionInput): Promise<MesExceptionWithInclude> {
  const existing = await prisma.mesException.findUnique({
    where: { id: input.exceptionId }
  });

  if (!existing) {
    throw new AppError(404, "MES_EXCEPTION_NOT_FOUND", `MES exception ${input.exceptionId} not found`);
  }

  input.assertLineAccess?.(existing.line);

  if (!canTransitionStatus(existing.status, MesExceptionStatus.resolved, validMesExceptionTransitions)) {
    throw new AppError(409, "INVALID_MES_EXCEPTION_STATUS_TRANSITION", `Cannot transition ${existing.status} -> resolved`);
  }

  return prisma.$transaction(async (tx) => {
    const next = await tx.mesException.update({
      where: { id: existing.id },
      data: {
        status: MesExceptionStatus.resolved,
        resolvedAt: new Date(),
        resolvedByUserId: input.actorUserId,
        resolutionNote: input.resolutionNote.trim()
      },
      include: mesExceptionInclude
    });

    await createAuditEvent(tx, {
      actorUserId: input.actorUserId,
      action: "mes.exception_resolved",
      entityType: "mes_exception",
      entityId: next.id,
      metadata: {
        fromStatus: existing.status,
        toStatus: next.status,
        resolutionNote: next.resolutionNote
      }
    });

    return next;
  });
}

export interface UpdateMesExceptionOwnerInput {
  actorUserId: string;
  exceptionId: string;
  ownerUserId: string | null;
  assertLineAccess?: (line: string) => void;
  isUserEligibleForLine?: (userId: string, line: string) => Promise<boolean>;
}

export async function updateMesExceptionOwner(input: UpdateMesExceptionOwnerInput): Promise<MesExceptionWithInclude> {
  const existing = await prisma.mesException.findUnique({
    where: {
      id: input.exceptionId
    }
  });

  if (!existing) {
    throw new AppError(404, "MES_EXCEPTION_NOT_FOUND", `MES exception ${input.exceptionId} not found`);
  }

  input.assertLineAccess?.(existing.line);

  if (input.ownerUserId && input.isUserEligibleForLine) {
    const eligible = await input.isUserEligibleForLine(input.ownerUserId, existing.line);
    if (!eligible) {
      throw new AppError(409, "OWNER_SCOPE_MISMATCH", "Owner must have access to the exception line");
    }
  }

  return prisma.$transaction(async (tx) => {
    const next = await tx.mesException.update({
      where: {
        id: existing.id
      },
      data: {
        ownerUserId: input.ownerUserId
      },
      include: mesExceptionInclude
    });

    await createAuditEvent(tx, {
      actorUserId: input.actorUserId,
      action: "mes.exception_owner_updated",
      entityType: "mes_exception",
      entityId: next.id,
      metadata: {
        fromOwnerUserId: existing.ownerUserId,
        toOwnerUserId: next.ownerUserId
      }
    });

    return next;
  });
}

export interface SnoozeMesExceptionInput {
  actorUserId: string;
  exceptionId: string;
  snoozedUntil?: Date;
  snoozeReason?: string;
  toNextShift: boolean;
  clear: boolean;
  assertLineAccess?: (line: string) => void;
  resolveSnoozeUntilFromNextShift?: (line: string, now: Date) => Promise<Date>;
}

export async function snoozeMesException(input: SnoozeMesExceptionInput): Promise<MesExceptionWithInclude> {
  const existing = await prisma.mesException.findUnique({
    where: {
      id: input.exceptionId
    }
  });

  if (!existing) {
    throw new AppError(404, "MES_EXCEPTION_NOT_FOUND", `MES exception ${input.exceptionId} not found`);
  }

  input.assertLineAccess?.(existing.line);

  if (existing.status === MesExceptionStatus.resolved) {
    throw new AppError(409, "MES_EXCEPTION_ALREADY_RESOLVED", "Cannot snooze a resolved exception");
  }

  const now = new Date();
  let snoozedUntil: Date | null = null;
  let snoozeReason: string | null = null;

  if (!input.clear) {
    if (input.snoozedUntil) {
      if (input.snoozedUntil <= now) {
        throw new AppError(422, "INVALID_SNOOZE_UNTIL", "snoozedUntil must be in the future");
      }
      snoozedUntil = input.snoozedUntil;
    } else {
      snoozedUntil = input.resolveSnoozeUntilFromNextShift
        ? await input.resolveSnoozeUntilFromNextShift(existing.line, now)
        : new Date(now.getTime() + 8 * 60 * 60 * 1000);
    }

    snoozeReason = input.snoozeReason?.trim() || (input.toNextShift || !input.snoozedUntil ? "Snoozed to next shift." : null);
  }

  return prisma.$transaction(async (tx) => {
    const next = await tx.mesException.update({
      where: {
        id: existing.id
      },
      data: {
        snoozedUntil,
        snoozeReason
      },
      include: mesExceptionInclude
    });

    await createAuditEvent(tx, {
      actorUserId: input.actorUserId,
      action: "mes.exception_snoozed",
      entityType: "mes_exception",
      entityId: next.id,
      metadata: {
        previousSnoozedUntil: existing.snoozedUntil,
        snoozedUntil: next.snoozedUntil,
        snoozeReason: next.snoozeReason,
        cleared: input.clear
      }
    });

    return next;
  });
}

export interface MesExceptionBulkMutationFailure {
  exceptionId: string;
  success: false;
  error: {
    code: string;
    message: string;
  };
}

export interface MesExceptionBulkMutationSuccess {
  exceptionId: string;
  success: true;
  exception: MesExceptionWithInclude;
}

export type MesExceptionBulkMutationResult = MesExceptionBulkMutationFailure | MesExceptionBulkMutationSuccess;

export interface MesExceptionBulkMutationResponse {
  line: string;
  summary: {
    total: number;
    success: number;
    failed: number;
  };
  results: MesExceptionBulkMutationResult[];
}

export interface BulkAcknowledgeMesExceptionsInput {
  actorUserId: string;
  line: string;
  exceptionIds: string[];
  acknowledgementNote?: string;
}

export async function bulkAcknowledgeMesExceptions(
  input: BulkAcknowledgeMesExceptionsInput
): Promise<MesExceptionBulkMutationResponse> {
  const uniqueIds = Array.from(new Set(input.exceptionIds));
  const existingItems = await prisma.mesException.findMany({
    where: {
      id: {
        in: uniqueIds
      }
    },
    select: {
      id: true,
      line: true,
      status: true,
      acknowledgementNote: true
    }
  });
  const existingById = new Map(existingItems.map((item) => [item.id, item]));

  const results: MesExceptionBulkMutationResult[] = [];

  for (const exceptionId of uniqueIds) {
    const existing = existingById.get(exceptionId);
    if (!existing) {
      results.push({
        exceptionId,
        success: false,
        error: {
          code: "MES_EXCEPTION_NOT_FOUND",
          message: `MES exception ${exceptionId} not found`
        }
      });
      continue;
    }

    if (existing.line !== input.line) {
      results.push({
        exceptionId,
        success: false,
        error: {
          code: "MES_EXCEPTION_LINE_MISMATCH",
          message: `MES exception ${exceptionId} is assigned to ${existing.line}, not ${input.line}`
        }
      });
      continue;
    }

    if (!canTransitionStatus(existing.status, MesExceptionStatus.acknowledged, validMesExceptionTransitions)) {
      results.push({
        exceptionId,
        success: false,
        error: {
          code: "INVALID_MES_EXCEPTION_STATUS_TRANSITION",
          message: `Cannot transition ${existing.status} -> acknowledged`
        }
      });
      continue;
    }

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.mesException.update({
        where: {
          id: existing.id
        },
        data: {
          status: MesExceptionStatus.acknowledged,
          acknowledgedAt: new Date(),
          acknowledgedByUserId: input.actorUserId,
          acknowledgementNote:
            input.acknowledgementNote === undefined
              ? existing.acknowledgementNote
              : (input.acknowledgementNote.trim() || null)
        },
        include: mesExceptionInclude
      });

      await createAuditEvent(tx, {
        actorUserId: input.actorUserId,
        action: "mes.exception_acknowledged",
        entityType: "mes_exception",
        entityId: next.id,
        metadata: {
          fromStatus: existing.status,
          toStatus: next.status,
          acknowledgementNote: next.acknowledgementNote,
          bulk: true
        }
      });

      return next;
    });

    results.push({
      exceptionId,
      success: true,
      exception: updated
    });
  }

  const successCount = results.filter((item) => item.success).length;
  return {
    line: input.line,
    summary: {
      total: results.length,
      success: successCount,
      failed: results.length - successCount
    },
    results
  };
}

export interface BulkResolveMesExceptionsInput {
  actorUserId: string;
  line: string;
  exceptionIds: string[];
  resolutionNote: string;
}

export async function bulkResolveMesExceptions(
  input: BulkResolveMesExceptionsInput
): Promise<MesExceptionBulkMutationResponse> {
  const uniqueIds = Array.from(new Set(input.exceptionIds));
  const existingItems = await prisma.mesException.findMany({
    where: {
      id: {
        in: uniqueIds
      }
    },
    select: {
      id: true,
      line: true,
      status: true
    }
  });
  const existingById = new Map(existingItems.map((item) => [item.id, item]));

  const results: MesExceptionBulkMutationResult[] = [];

  for (const exceptionId of uniqueIds) {
    const existing = existingById.get(exceptionId);
    if (!existing) {
      results.push({
        exceptionId,
        success: false,
        error: {
          code: "MES_EXCEPTION_NOT_FOUND",
          message: `MES exception ${exceptionId} not found`
        }
      });
      continue;
    }

    if (existing.line !== input.line) {
      results.push({
        exceptionId,
        success: false,
        error: {
          code: "MES_EXCEPTION_LINE_MISMATCH",
          message: `MES exception ${exceptionId} is assigned to ${existing.line}, not ${input.line}`
        }
      });
      continue;
    }

    if (!canTransitionStatus(existing.status, MesExceptionStatus.resolved, validMesExceptionTransitions)) {
      results.push({
        exceptionId,
        success: false,
        error: {
          code: "INVALID_MES_EXCEPTION_STATUS_TRANSITION",
          message: `Cannot transition ${existing.status} -> resolved`
        }
      });
      continue;
    }

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.mesException.update({
        where: {
          id: existing.id
        },
        data: {
          status: MesExceptionStatus.resolved,
          resolvedAt: new Date(),
          resolvedByUserId: input.actorUserId,
          resolutionNote: input.resolutionNote.trim()
        },
        include: mesExceptionInclude
      });

      await createAuditEvent(tx, {
        actorUserId: input.actorUserId,
        action: "mes.exception_resolved",
        entityType: "mes_exception",
        entityId: next.id,
        metadata: {
          fromStatus: existing.status,
          toStatus: next.status,
          resolutionNote: next.resolutionNote,
          bulk: true
        }
      });

      return next;
    });

    results.push({
      exceptionId,
      success: true,
      exception: updated
    });
  }

  const successCount = results.filter((item) => item.success).length;
  return {
    line: input.line,
    summary: {
      total: results.length,
      success: successCount,
      failed: results.length - successCount
    },
    results
  };
}

export interface GetExceptionEscalationPolicyInput {
  line: string;
}

export function getExceptionEscalationPolicy(
  input: GetExceptionEscalationPolicyInput
): Promise<ExceptionEscalationPolicyWithInclude | null> {
  return prisma.exceptionEscalationPolicy.findUnique({
    where: {
      line: input.line
    },
    include: exceptionEscalationPolicyInclude
  });
}

export interface UpsertExceptionEscalationPolicyInput {
  actorUserId: string;
  line: string;
  acknowledgeWithinMinutes: number;
  resolveWithinMinutes: number;
  escalationIntervalMinutes: number;
  escalationRoles: string[];
  active: boolean;
}

export async function upsertExceptionEscalationPolicy(
  input: UpsertExceptionEscalationPolicyInput
): Promise<ExceptionEscalationPolicyWithInclude> {
  const normalizedRoles = Array.from(new Set(input.escalationRoles.map((role) => role.trim().toLowerCase())));

  return prisma.$transaction(async (tx) => {
    const policy = await tx.exceptionEscalationPolicy.upsert({
      where: {
        line: input.line
      },
      create: {
        line: input.line,
        acknowledgeWithinMinutes: input.acknowledgeWithinMinutes,
        resolveWithinMinutes: input.resolveWithinMinutes,
        escalationIntervalMinutes: input.escalationIntervalMinutes,
        escalationRoles: normalizedRoles as Prisma.InputJsonValue,
        active: input.active,
        createdByUserId: input.actorUserId,
        updatedByUserId: input.actorUserId
      },
      update: {
        acknowledgeWithinMinutes: input.acknowledgeWithinMinutes,
        resolveWithinMinutes: input.resolveWithinMinutes,
        escalationIntervalMinutes: input.escalationIntervalMinutes,
        escalationRoles: normalizedRoles as Prisma.InputJsonValue,
        active: input.active,
        updatedByUserId: input.actorUserId
      },
      include: exceptionEscalationPolicyInclude
    });

    await createAuditEvent(tx, {
      actorUserId: input.actorUserId,
      action: "mes.exception_escalation_policy_upserted",
      entityType: "exception_escalation_policy",
      entityId: policy.id,
      metadata: {
        line: policy.line,
        acknowledgeWithinMinutes: policy.acknowledgeWithinMinutes,
        resolveWithinMinutes: policy.resolveWithinMinutes,
        escalationIntervalMinutes: policy.escalationIntervalMinutes,
        escalationRoles: normalizeEscalationRoles(policy.escalationRoles),
        active: policy.active
      }
    });

    return policy;
  });
}

export interface ListExceptionEscalationEventsInput {
  line: string;
  exceptionId?: string;
  limit: number;
}

export async function listExceptionEscalationEvents(
  input: ListExceptionEscalationEventsInput
): Promise<ExceptionEscalationEventWithInclude[]> {
  if (input.exceptionId) {
    const existing = await prisma.mesException.findUnique({
      where: {
        id: input.exceptionId
      },
      select: {
        line: true
      }
    });

    if (!existing) {
      throw new AppError(404, "MES_EXCEPTION_NOT_FOUND", `MES exception ${input.exceptionId} not found`);
    }

    if (existing.line !== input.line) {
      throw new AppError(
        409,
        "MES_EXCEPTION_LINE_MISMATCH",
        `MES exception ${input.exceptionId} is assigned to ${existing.line}, not ${input.line}`
      );
    }
  }

  return prisma.exceptionEscalationEvent.findMany({
    where: {
      line: input.line,
      exceptionId: input.exceptionId
    },
    orderBy: {
      createdAt: "desc"
    },
    take: input.limit,
    include: exceptionEscalationEventInclude
  });
}
