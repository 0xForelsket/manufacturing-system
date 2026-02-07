import {
  ChangeoverRunStatus,
  IntegrationSyncStatus,
  MaintenanceWindowStatus,
  MesExceptionStatus,
  NonconformanceStatus,
  PmTaskStatus,
  Prisma,
  ProductionEventType,
  QualityCheckResult,
  ScopeType,
  ShiftHandoverStatus,
  SignatureMeaning,
  SignatureMethod,
  WorkOrderOperationStatus,
  WorkOrderStatus
} from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { assertLineScope, hasPermission, requireAuthContext } from "../auth/permissions.js";
import { verifySecret } from "../auth/secret.js";
import { decodeCursorToken, encodeCursorToken } from "../lib/cursor.js";
import { AppError } from "../lib/errors.js";
import { sha256 } from "../lib/hash.js";
import { boundedJsonObjectSchema } from "../lib/json-schema.js";
import { prisma } from "../lib/prisma.js";
import { requirePermission } from "../middleware/rbac.js";
import { createAuditEvent } from "../services/audit-service.js";
import {
  mesExceptionInclude,
  userSummarySelect,
  workOrderBaseInclude
} from "../services/includes.js";
import { fetchMesKpiSnapshot } from "../services/mes-kpi-adapter.js";
import {
  DEFAULT_EXCEPTION_ESCALATION_POLICY,
  normalizeEscalationRoles
} from "../services/mes-exception-escalation-service.js";
import {
  buildMesExceptionListWhere,
  buildMesExceptionOrderBy,
  buildMesExceptionTake
} from "../services/mes/exception-service.js";
import { buildWorkOrderListWhere } from "../services/mes/work-order-service.js";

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

export const mesKpiQuerySchema = z.object({
  line: z.string().min(1),
  machineId: z.string().min(1).optional(),
  windowMinutes: z.coerce.number().int().min(5).max(720).default(60)
});

export const workOrderCreateBodySchema = z.object({
  line: z.string().min(1),
  machineId: z.string().min(1).optional(),
  orderCode: z.string().min(1).max(80),
  partNumber: z.string().min(1).max(120),
  description: z.string().max(2_000).optional(),
  targetQuantity: z.coerce.number().int().positive(),
  priority: z.coerce.number().int().min(1).max(5).optional().default(3),
  plannedDurationMinutes: z.coerce.number().int().min(5).max(1_440).optional(),
  scheduledStartAt: z.coerce.date().optional(),
  dueAt: z.coerce.date().optional(),
  schedulerNote: z.string().max(500).optional(),
  operations: z.array(
    z.object({
      sequence: z.coerce.number().int().min(1).max(9_999),
      code: z.string().min(1).max(80),
      name: z.string().min(1).max(160),
      assignedUserId: z.string().min(1).optional()
    })
  ).min(1).max(50)
});

export const workOrderListQuerySchema = z.object({
  line: z.string().min(1),
  machineId: z.string().min(1).optional(),
  status: z.nativeEnum(WorkOrderStatus).optional(),
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50)
});

export const workOrderParamsSchema = z.object({
  workOrderId: z.string().min(1)
});

export const workOrderStatusBodySchema = z.object({
  status: z.nativeEnum(WorkOrderStatus),
  reason: z.string().max(1_000).optional(),
  credential: z.string().min(1).optional(),
  method: z.nativeEnum(SignatureMethod).optional(),
  deviceId: z.string().max(120).optional()
});

export const operationParamsSchema = z.object({
  workOrderId: z.string().min(1),
  operationId: z.string().min(1)
});

export const operationStatusBodySchema = z.object({
  status: z.nativeEnum(WorkOrderOperationStatus),
  assignedUserId: z.string().min(1).nullable().optional()
});

export const productionEventBodySchema = z.object({
  type: z.nativeEnum(ProductionEventType),
  quantity: z.coerce.number().int().positive().optional(),
  note: z.string().max(1_000).optional(),
  machineId: z.string().min(1).optional(),
  occurredAt: z.coerce.date().optional(),
  metadata: boundedJsonObjectSchema({ fieldName: "metadata", maxBytes: 16_384 }).optional()
});

const downtimeCreateBodySchema = z.object({
  line: z.string().min(1),
  machineId: z.string().min(1).optional(),
  workOrderId: z.string().min(1).optional(),
  reasonCode: z.string().min(1).max(80),
  comment: z.string().max(1_000).optional(),
  startedAt: z.coerce.date().optional(),
  endedAt: z.coerce.date().optional()
});

const downtimeCloseParamsSchema = z.object({
  eventId: z.string().min(1)
});

const downtimeCloseBodySchema = z.object({
  endedAt: z.coerce.date().optional(),
  comment: z.string().max(1_000).optional()
});

const oeeQuerySchema = z.object({
  line: z.string().min(1),
  machineId: z.string().min(1).optional(),
  windowMinutes: z.coerce.number().int().min(5).max(1_440).default(60)
});

const qualityCheckCreateBodySchema = z.object({
  line: z.string().min(1),
  machineId: z.string().min(1).optional(),
  workOrderId: z.string().min(1).optional(),
  checkpoint: z.string().min(1).max(160),
  result: z.nativeEnum(QualityCheckResult),
  measuredValue: z.coerce.number().finite().optional(),
  measuredUnit: z.string().max(40).optional(),
  note: z.string().max(1_000).optional()
});

const qualityCheckListQuerySchema = z.object({
  line: z.string().min(1),
  machineId: z.string().min(1).optional(),
  workOrderId: z.string().min(1).optional(),
  result: z.nativeEnum(QualityCheckResult).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100)
});

const nonconformanceCreateBodySchema = z.object({
  line: z.string().min(1),
  machineId: z.string().min(1).optional(),
  workOrderId: z.string().min(1).optional(),
  lotId: z.string().min(1).optional(),
  category: z.string().min(1).max(120),
  severity: z.string().min(1).max(40),
  description: z.string().min(1).max(2_000)
});

const nonconformanceListQuerySchema = z.object({
  line: z.string().min(1),
  status: z.nativeEnum(NonconformanceStatus).optional(),
  machineId: z.string().min(1).optional(),
  workOrderId: z.string().min(1).optional(),
  lotId: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100)
});

const nonconformanceParamsSchema = z.object({
  nonconformanceId: z.string().min(1)
});

const nonconformanceStatusBodySchema = z.object({
  status: z.nativeEnum(NonconformanceStatus),
  disposition: z.string().max(1_000).optional()
});

const materialLotCreateBodySchema = z.object({
  line: z.string().min(1),
  lotCode: z.string().min(1).max(120),
  partNumber: z.string().min(1).max(120),
  supplier: z.string().max(120).optional(),
  quantityReceived: z.coerce.number().int().positive()
});

const materialLotListQuerySchema = z.object({
  line: z.string().min(1),
  partNumber: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100)
});

const lotConsumptionBodySchema = z.object({
  lotId: z.string().min(1),
  quantity: z.coerce.number().int().positive(),
  consumedAt: z.coerce.date().optional()
});

const dispatchBoardQuerySchema = z.object({
  line: z.string().min(1),
  includeCompleted: queryBooleanSchema.optional().default(false),
  limit: z.coerce.number().int().min(1).max(200).default(100)
});

const dispatchScheduleBodySchema = z.object({
  machineId: z.string().min(1).nullable().optional(),
  scheduledStartAt: z.coerce.date().nullable().optional(),
  priority: z.coerce.number().int().min(1).max(5).optional(),
  plannedDurationMinutes: z.coerce.number().int().min(5).max(1_440).nullable().optional(),
  dueAt: z.coerce.date().nullable().optional(),
  schedulerNote: z.string().max(500).nullable().optional()
});

const integrationCreateBodySchema = z.object({
  line: z.string().min(1),
  system: z.string().min(1).max(80),
  direction: z.string().min(1).max(40),
  entityType: z.string().min(1).max(80),
  entityId: z.string().min(1).max(120),
  workOrderId: z.string().min(1).optional(),
  payload: boundedJsonObjectSchema({ fieldName: "payload", maxBytes: 131_072 }).optional()
});

const integrationListQuerySchema = z.object({
  line: z.string().min(1),
  system: z.string().min(1).optional(),
  status: z.nativeEnum(IntegrationSyncStatus).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100)
});

const integrationJobParamsSchema = z.object({
  jobId: z.string().min(1)
});

const integrationReconciliationQuerySchema = z.object({
  line: z.string().min(1),
  system: z.string().min(1).optional(),
  windowMinutes: z.coerce.number().int().min(15).max(10_080).default(1_440)
});

const mesExceptionCreateBodySchema = z.object({
  line: z.string().min(1),
  machineId: z.string().min(1).optional(),
  workOrderId: z.string().min(1).optional(),
  type: z.string().min(1).max(80),
  severity: z.enum(["low", "medium", "high", "critical"]).default("medium"),
  title: z.string().min(1).max(160),
  description: z.string().max(2_000).optional()
});

const mesExceptionListQuerySchema = z.object({
  line: z.string().min(1),
  status: z.nativeEnum(MesExceptionStatus).optional(),
  machineId: z.string().min(1).optional(),
  workOrderId: z.string().min(1).optional(),
  ownerUserId: z.string().min(1).optional(),
  includeSnoozed: queryBooleanSchema.optional().default(false),
  search: z.string().trim().max(160).optional(),
  sort: z.enum(["createdAt", "updatedAt", "severity", "ackDueAt", "resolveDueAt"]).default("createdAt"),
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50)
});

const mesExceptionParamsSchema = z.object({
  exceptionId: z.string().min(1)
});

const mesExceptionAcknowledgeBodySchema = z.object({
  acknowledgementNote: z.string().max(500).optional()
});

const mesExceptionResolveBodySchema = z.object({
  resolutionNote: z.string().min(1).max(1_000)
});

const mesExceptionOwnerBodySchema = z.object({
  ownerUserId: z.string().min(1).nullable()
});

const mesExceptionSnoozeBodySchema = z.object({
  snoozedUntil: z.coerce.date().optional(),
  snoozeReason: z.string().max(500).optional(),
  toNextShift: z.boolean().optional().default(false),
  clear: z.boolean().optional().default(false)
});

const mesExceptionBulkAcknowledgeBodySchema = z.object({
  line: z.string().min(1),
  exceptionIds: z.array(z.string().min(1)).min(1).max(200),
  acknowledgementNote: z.string().max(500).optional()
});

const mesExceptionBulkResolveBodySchema = z.object({
  line: z.string().min(1),
  exceptionIds: z.array(z.string().min(1)).min(1).max(200),
  resolutionNote: z.string().min(1).max(1_000)
});

const exceptionEscalationPolicyQuerySchema = z.object({
  line: z.string().min(1)
});

const exceptionEscalationPolicyUpsertBodySchema = z.object({
  line: z.string().min(1),
  acknowledgeWithinMinutes: z.coerce.number().int().min(1).max(1_440),
  resolveWithinMinutes: z.coerce.number().int().min(1).max(10_080),
  escalationIntervalMinutes: z.coerce.number().int().min(1).max(1_440),
  escalationRoles: z.array(z.string().trim().min(2).max(40).regex(/^[a-z_]+$/)).min(1).max(8),
  active: z.boolean().default(true)
});

const exceptionEscalationListQuerySchema = z.object({
  line: z.string().min(1),
  exceptionId: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100)
});

const shiftCodeSchema = z.enum(["A", "B", "C"]);
const handoverPrioritySchema = z.enum(["low", "medium", "high", "critical"]);

const handoverCreateBodySchema = z.object({
  line: z.string().min(1),
  shiftCode: shiftCodeSchema.optional(),
  startedAt: z.coerce.date().optional(),
  endedAt: z.coerce.date().optional(),
  summary: z.string().max(2_000).optional(),
  templateId: z.string().min(1).optional()
});

const handoverCurrentQuerySchema = z.object({
  line: z.string().min(1)
});

const handoverListQuerySchema = z.object({
  line: z.string().min(1),
  status: z.nativeEnum(ShiftHandoverStatus).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50)
});

const handoverParamsSchema = z.object({
  handoverId: z.string().min(1)
});

const handoverEntryCreateBodySchema = z.object({
  category: z.string().min(1).max(80),
  priority: handoverPrioritySchema.default("medium"),
  title: z.string().min(1).max(160),
  details: z.string().max(2_000).optional(),
  exceptionId: z.string().min(1).optional(),
  carriedForward: z.boolean().optional().default(false),
  resolved: z.boolean().optional().default(false)
});

const handoverSignoffBodySchema = z.object({
  summary: z.string().max(2_000).optional()
});

const handoverTemplateQuerySchema = z.object({
  line: z.string().min(1),
  shiftCode: shiftCodeSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50)
});

const handoverTemplateParamsSchema = z.object({
  templateId: z.string().min(1)
});

const handoverTemplateEntrySchema = z.object({
  category: z.string().min(1).max(80),
  priority: handoverPrioritySchema.default("medium"),
  title: z.string().min(1).max(160),
  details: z.string().max(2_000).optional()
});

const handoverTemplateCreateBodySchema = z.object({
  line: z.string().min(1),
  name: z.string().min(1).max(120),
  shiftCode: shiftCodeSchema,
  durationMinutes: z.coerce.number().int().min(60).max(720),
  summaryTemplate: z.string().max(2_000).optional(),
  entryTemplates: z.array(handoverTemplateEntrySchema).max(50).optional()
});

const handoverTemplateUpdateBodySchema = z.object({
  name: z.string().min(1).max(120).optional(),
  shiftCode: shiftCodeSchema.optional(),
  durationMinutes: z.coerce.number().int().min(60).max(720).optional(),
  summaryTemplate: z.string().max(2_000).nullable().optional(),
  entryTemplates: z.array(handoverTemplateEntrySchema).max(50).optional()
});

const mesPreferenceQuerySchema = z.object({
  line: z.string().min(1),
  namespace: z.string().min(1).max(120)
});

const mesPreferenceUpsertBodySchema = z.object({
  line: z.string().min(1),
  namespace: z.string().min(1).max(120),
  payload: boundedJsonObjectSchema({ fieldName: "payload", maxBytes: 32_768 })
});

const plannerTemplateQuerySchema = z.object({
  line: z.string().min(1),
  limit: z.coerce.number().int().min(1).max(200).default(100)
});

const plannerTemplateParamsSchema = z.object({
  templateId: z.string().min(1)
});

const plannerScheduleDefaultsSchema = z.object({
  machineId: z.string().min(1).nullable().optional(),
  scheduledStartAt: z.string().datetime().nullable().optional(),
  plannedDurationMinutes: z.coerce.number().int().min(5).max(1_440).nullable().optional(),
  dueAt: z.string().datetime().nullable().optional(),
  priority: z.coerce.number().int().min(1).max(5).nullable().optional(),
  schedulerNote: z.string().max(500).nullable().optional()
}).strict();

const plannerTemplateCreateBodySchema = z.object({
  line: z.string().min(1),
  name: z.string().min(1).max(120),
  description: z.string().max(1_000).optional(),
  scheduleDefaults: plannerScheduleDefaultsSchema
});

const plannerTemplateUpdateBodySchema = z.object({
  name: z.string().min(1).max(120).optional(),
  description: z.string().max(1_000).nullable().optional(),
  scheduleDefaults: plannerScheduleDefaultsSchema.optional()
});

export const workOrderListCursorSchema = z.object({
  workOrderId: z.string().min(1)
});

const mesExceptionCursorSchema = z.object({
  createdAt: z.string().datetime(),
  exceptionId: z.string().min(1)
});

const mesSavedFiltersPreferenceSchema = z.object({
  status: z.enum(["all", "open", "acknowledged", "resolved"]).optional(),
  ownerUserId: z.string().max(120).optional(),
  search: z.string().max(160).optional(),
  includeSnoozed: z.boolean().optional(),
  sort: z.enum(["createdAt", "updatedAt", "severity", "ackDueAt", "resolveDueAt"]).optional()
}).strict();

const mesDashboardLayoutPreferenceSchema = z.object({
  showMyTasksPanel: z.boolean().optional()
}).strict();

const dispatchBulkScheduleBodySchema = z.object({
  line: z.string().min(1),
  dryRun: z.boolean().default(false),
  items: z.array(
    z.object({
      workOrderId: z.string().min(1),
      machineId: z.string().min(1).nullable().optional(),
      scheduledStartAt: z.coerce.date().nullable().optional(),
      priority: z.coerce.number().int().min(1).max(5).optional(),
      plannedDurationMinutes: z.coerce.number().int().min(5).max(1_440).nullable().optional(),
      dueAt: z.coerce.date().nullable().optional(),
      schedulerNote: z.string().max(500).nullable().optional()
    })
  ).min(1).max(200)
});

const mesMyWorkQuerySchema = z.object({
  line: z.string().min(1),
  dueWindowDays: z.coerce.number().int().min(1).max(30).default(7)
});

const changeoverStandardCreateBodySchema = z.object({
  line: z.string().min(1),
  machineId: z.string().min(1).optional(),
  name: z.string().min(1).max(160),
  description: z.string().max(1_000).optional(),
  expectedMinutes: z.coerce.number().int().min(1).max(480),
  steps: z.array(z.string().min(1).max(240)).max(40).optional()
});

const changeoverStandardListQuerySchema = z.object({
  line: z.string().min(1),
  machineId: z.string().min(1).optional(),
  active: queryBooleanSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100)
});

const changeoverStandardParamsSchema = z.object({
  standardId: z.string().min(1)
});

const changeoverStandardUpdateBodySchema = z.object({
  name: z.string().min(1).max(160).optional(),
  description: z.string().max(1_000).nullable().optional(),
  expectedMinutes: z.coerce.number().int().min(1).max(480).optional(),
  steps: z.array(z.string().min(1).max(240)).max(40).optional(),
  active: z.boolean().optional()
});

const changeoverRunCreateBodySchema = z.object({
  line: z.string().min(1),
  machineId: z.string().min(1).optional(),
  workOrderId: z.string().min(1).optional(),
  standardId: z.string().min(1).optional(),
  plannedStartAt: z.coerce.date().optional(),
  expectedMinutes: z.coerce.number().int().min(1).max(480).optional(),
  note: z.string().max(1_000).optional()
});

const changeoverRunListQuerySchema = z.object({
  line: z.string().min(1),
  status: z.nativeEnum(ChangeoverRunStatus).optional(),
  machineId: z.string().min(1).optional(),
  workOrderId: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100)
});

const changeoverRunParamsSchema = z.object({
  runId: z.string().min(1)
});

const changeoverRunStartBodySchema = z.object({
  startedAt: z.coerce.date().optional(),
  note: z.string().max(1_000).optional()
});

const changeoverRunCompleteBodySchema = z.object({
  endedAt: z.coerce.date().optional(),
  note: z.string().max(1_000).optional()
});

const maintenanceWindowCreateBodySchema = z.object({
  line: z.string().min(1),
  machineId: z.string().min(1).optional(),
  title: z.string().min(1).max(160),
  reason: z.string().max(1_000).optional(),
  startsAt: z.coerce.date(),
  endsAt: z.coerce.date()
});

const maintenanceWindowListQuerySchema = z.object({
  line: z.string().min(1),
  machineId: z.string().min(1).optional(),
  status: z.nativeEnum(MaintenanceWindowStatus).optional(),
  includePast: queryBooleanSchema.optional().default(false),
  limit: z.coerce.number().int().min(1).max(200).default(100)
});

const maintenanceWindowParamsSchema = z.object({
  windowId: z.string().min(1)
});

const maintenanceWindowStatusBodySchema = z.object({
  status: z.nativeEnum(MaintenanceWindowStatus),
  closureNote: z.string().max(500).optional()
});

const pmTaskCreateBodySchema = z.object({
  line: z.string().min(1),
  machineId: z.string().min(1).optional(),
  title: z.string().min(1).max(160),
  description: z.string().max(2_000).optional(),
  dueAt: z.coerce.date().optional(),
  lockPlanning: z.boolean().optional().default(true)
});

const pmTaskListQuerySchema = z.object({
  line: z.string().min(1),
  machineId: z.string().min(1).optional(),
  status: z.nativeEnum(PmTaskStatus).optional(),
  lockPlanning: queryBooleanSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100)
});

const pmTaskParamsSchema = z.object({
  taskId: z.string().min(1)
});

const pmTaskStatusBodySchema = z.object({
  status: z.nativeEnum(PmTaskStatus),
  lockPlanning: z.boolean().optional(),
  resolutionNote: z.string().max(1_000).optional()
});

export const validWorkOrderTransitions: Record<WorkOrderStatus, WorkOrderStatus[]> = {
  planned: ["in_progress", "cancelled"],
  in_progress: ["completed", "cancelled"],
  completed: [],
  cancelled: []
};

export const validOperationTransitions: Record<WorkOrderOperationStatus, WorkOrderOperationStatus[]> = {
  planned: ["in_progress", "completed", "skipped"],
  in_progress: ["completed", "skipped"],
  completed: [],
  skipped: []
};

const validNonconformanceTransitions: Record<NonconformanceStatus, NonconformanceStatus[]> = {
  open: ["contained", "resolved", "closed"],
  contained: ["resolved", "closed"],
  resolved: ["closed"],
  closed: []
};

const validMesExceptionTransitions: Record<MesExceptionStatus, MesExceptionStatus[]> = {
  open: ["acknowledged", "resolved"],
  acknowledged: ["resolved"],
  resolved: []
};

const validChangeoverRunTransitions: Record<ChangeoverRunStatus, ChangeoverRunStatus[]> = {
  planned: ["in_progress", "cancelled"],
  in_progress: ["completed", "cancelled"],
  completed: [],
  cancelled: []
};

const validMaintenanceWindowTransitions: Record<MaintenanceWindowStatus, MaintenanceWindowStatus[]> = {
  scheduled: ["completed", "cancelled"],
  completed: [],
  cancelled: []
};

const validPmTaskTransitions: Record<PmTaskStatus, PmTaskStatus[]> = {
  open: ["in_progress", "resolved", "cancelled"],
  in_progress: ["resolved", "cancelled"],
  resolved: [],
  cancelled: []
};

export function canTransitionStatus<T extends string>(from: T, to: T, transitions: Record<T, T[]>): boolean {
  if (from === to) {
    return true;
  }
  return transitions[from].includes(to);
}

function assertValidShiftWindow(startedAt: Date, endedAt: Date): void {
  if (endedAt <= startedAt) {
    throw new AppError(422, "INVALID_SHIFT_WINDOW", "Shift endedAt must be after startedAt");
  }
}

function buildDefaultEscalationPolicy(line: string) {
  return {
    policyId: null as string | null,
    line,
    acknowledgeWithinMinutes: DEFAULT_EXCEPTION_ESCALATION_POLICY.acknowledgeWithinMinutes,
    resolveWithinMinutes: DEFAULT_EXCEPTION_ESCALATION_POLICY.resolveWithinMinutes,
    escalationIntervalMinutes: DEFAULT_EXCEPTION_ESCALATION_POLICY.escalationIntervalMinutes,
    escalationRoles: [...DEFAULT_EXCEPTION_ESCALATION_POLICY.escalationRoles],
    active: false,
    createdAt: null as Date | null,
    updatedAt: null as Date | null,
    createdBy: null as { id: string; displayName: string; email: string } | null,
    updatedBy: null as { id: string; displayName: string; email: string } | null
  };
}

const exceptionSeverityRank: Record<string, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1
};

function compareExceptionSeverity(left: string, right: string): number {
  return (exceptionSeverityRank[right] ?? 0) - (exceptionSeverityRank[left] ?? 0);
}

function parseHandoverTemplateEntries(value: unknown): Array<{
  category: string;
  priority: "low" | "medium" | "high" | "critical";
  title: string;
  details: string | null;
}> {
  if (!Array.isArray(value)) {
    return [];
  }

  const parsed: Array<{
    category: string;
    priority: "low" | "medium" | "high" | "critical";
    title: string;
    details: string | null;
  }> = [];

  for (const rawEntry of value) {
    if (!rawEntry || typeof rawEntry !== "object") {
      continue;
    }
    const entry = rawEntry as Record<string, unknown>;
    if (typeof entry.category !== "string" || typeof entry.title !== "string") {
      continue;
    }
    const normalizedPriority = entry.priority;
    if (
      normalizedPriority !== "low" &&
      normalizedPriority !== "medium" &&
      normalizedPriority !== "high" &&
      normalizedPriority !== "critical"
    ) {
      continue;
    }
    parsed.push({
      category: entry.category.trim().toLowerCase(),
      priority: normalizedPriority,
      title: entry.title.trim(),
      details: typeof entry.details === "string" ? entry.details.trim() : null
    });
  }

  return parsed;
}

async function resolveSnoozeUntilFromNextShift(line: string, now: Date): Promise<Date> {
  const currentShift = await prisma.shiftHandover.findFirst({
    where: {
      line,
      startedAt: {
        lte: now
      },
      endedAt: {
        gt: now
      }
    },
    orderBy: {
      endedAt: "asc"
    },
    select: {
      endedAt: true
    }
  });

  if (currentShift?.endedAt) {
    return currentShift.endedAt;
  }

  return new Date(now.getTime() + 8 * 60 * 60 * 1000);
}

export async function assertMachineMatchesLine(machineId: string, line: string): Promise<void> {
  const machine = await prisma.machine.findUnique({ where: { id: machineId } });
  if (!machine) {
    throw new AppError(404, "MACHINE_NOT_FOUND", `Machine ${machineId} not found`);
  }

  if (machine.line !== line) {
    throw new AppError(409, "MACHINE_LINE_MISMATCH", `Machine ${machineId} is assigned to ${machine.line}, not ${line}`);
  }
}

export async function isUserEligibleForLine(userId: string, line: string): Promise<boolean> {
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

export function deriveScheduledEndAt(
  scheduledStartAt: Date | null | undefined,
  plannedDurationMinutes: number | null | undefined
): Date | null {
  if (!scheduledStartAt || !plannedDurationMinutes || plannedDurationMinutes <= 0) {
    return null;
  }

  return new Date(scheduledStartAt.getTime() + plannedDurationMinutes * 60_000);
}

function calculateMinutesBetween(startedAt: Date, endedAt: Date): number {
  return Math.max(0, Math.round((endedAt.getTime() - startedAt.getTime()) / 60_000));
}

function toInterval(order: {
  id: string;
  machineId: string | null;
  scheduledStartAt: Date | null;
  scheduledEndAt: Date | null;
  plannedDurationMinutes: number | null;
}): { machineId: string; workOrderId: string; startsAt: number; endsAt: number } | null {
  if (!order.machineId || !order.scheduledStartAt) {
    return null;
  }

  const endsAtDate =
    order.scheduledEndAt ??
    deriveScheduledEndAt(order.scheduledStartAt, order.plannedDurationMinutes ?? null);
  if (!endsAtDate) {
    return null;
  }

  return {
    machineId: order.machineId,
    workOrderId: order.id,
    startsAt: order.scheduledStartAt.getTime(),
    endsAt: endsAtDate.getTime()
  };
}

function buildScheduleConflictMap(
  orders: Array<{
    id: string;
    machineId: string | null;
    scheduledStartAt: Date | null;
    scheduledEndAt: Date | null;
    plannedDurationMinutes: number | null;
  }>
): Map<string, string[]> {
  const conflicts = new Map<string, Set<string>>();
  const machineIntervals = new Map<
    string,
    Array<{ machineId: string; workOrderId: string; startsAt: number; endsAt: number }>
  >();

  for (const order of orders) {
    const interval = toInterval(order);
    if (!interval) {
      continue;
    }
    const current = machineIntervals.get(interval.machineId) ?? [];
    current.push(interval);
    machineIntervals.set(interval.machineId, current);
  }

  for (const intervals of machineIntervals.values()) {
    intervals.sort((a, b) => a.startsAt - b.startsAt);
    for (let i = 0; i < intervals.length; i += 1) {
      for (let j = i + 1; j < intervals.length; j += 1) {
        const left = intervals[i];
        const right = intervals[j];
        if (right.startsAt >= left.endsAt) {
          break;
        }

        if (left.startsAt < right.endsAt && right.startsAt < left.endsAt) {
          const leftSet = conflicts.get(left.workOrderId) ?? new Set<string>();
          leftSet.add(right.workOrderId);
          conflicts.set(left.workOrderId, leftSet);

          const rightSet = conflicts.get(right.workOrderId) ?? new Set<string>();
          rightSet.add(left.workOrderId);
          conflicts.set(right.workOrderId, rightSet);
        }
      }
    }
  }

  return new Map(
    Array.from(conflicts.entries()).map(([workOrderId, conflictSet]) => [
      workOrderId,
      Array.from(conflictSet).sort()
    ])
  );
}

function intervalsOverlap(startA: number, endA: number, startB: number, endB: number): boolean {
  return startA < endB && startB < endA;
}

function buildMaintenanceOverlapMap(
  orders: Array<{
    id: string;
    machineId: string | null;
    scheduledStartAt: Date | null;
    scheduledEndAt: Date | null;
    plannedDurationMinutes: number | null;
  }>,
  windows: Array<{
    id: string;
    machineId: string | null;
    startsAt: Date;
    endsAt: Date;
  }>
): Map<string, string[]> {
  const overlaps = new Map<string, Set<string>>();

  for (const order of orders) {
    const interval = toInterval(order);
    if (!interval) {
      continue;
    }

    for (const window of windows) {
      if (window.machineId && window.machineId !== interval.machineId) {
        continue;
      }
      if (
        !intervalsOverlap(
          interval.startsAt,
          interval.endsAt,
          window.startsAt.getTime(),
          window.endsAt.getTime()
        )
      ) {
        continue;
      }

      const match = overlaps.get(order.id) ?? new Set<string>();
      match.add(window.id);
      overlaps.set(order.id, match);
    }
  }

  return new Map(
    Array.from(overlaps.entries()).map(([workOrderId, windowIds]) => [
      workOrderId,
      Array.from(windowIds).sort()
    ])
  );
}

function buildPmLockoutMap(
  orders: Array<{
    id: string;
    machineId: string | null;
  }>,
  tasks: Array<{
    id: string;
    machineId: string | null;
  }>
): Map<string, string[]> {
  const lockouts = new Map<string, Set<string>>();

  for (const order of orders) {
    if (!order.machineId) {
      continue;
    }

    for (const task of tasks) {
      if (task.machineId && task.machineId !== order.machineId) {
        continue;
      }

      const match = lockouts.get(order.id) ?? new Set<string>();
      match.add(task.id);
      lockouts.set(order.id, match);
    }
  }

  return new Map(
    Array.from(lockouts.entries()).map(([workOrderId, taskIds]) => [
      workOrderId,
      Array.from(taskIds).sort()
    ])
  );
}

export async function assertPlanningLockouts(params: {
  line: string;
  machineId: string | null;
  scheduledStartAt: Date | null;
  scheduledEndAt: Date | null;
}): Promise<void> {
  if (!params.machineId || !params.scheduledStartAt) {
    return;
  }

  const plannedEndAt = params.scheduledEndAt ?? new Date(params.scheduledStartAt.getTime() + 60_000);
  const [window, pmTask] = await Promise.all([
    prisma.maintenanceWindow.findFirst({
      where: {
        line: params.line,
        status: MaintenanceWindowStatus.scheduled,
        OR: [{ machineId: null }, { machineId: params.machineId }],
        startsAt: {
          lt: plannedEndAt
        },
        endsAt: {
          gt: params.scheduledStartAt
        }
      },
      orderBy: { startsAt: "asc" },
      select: {
        id: true,
        title: true,
        startsAt: true,
        endsAt: true
      }
    }),
    prisma.pmTask.findFirst({
      where: {
        line: params.line,
        status: {
          in: [PmTaskStatus.open, PmTaskStatus.in_progress]
        },
        lockPlanning: true,
        OR: [{ machineId: null }, { machineId: params.machineId }]
      },
      orderBy: [{ status: "asc" }, { dueAt: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        title: true,
        status: true
      }
    })
  ]);

  if (window) {
    throw new AppError(
      409,
      "MAINTENANCE_WINDOW_CONFLICT",
      `Schedule overlaps maintenance window "${window.title}" (${window.startsAt.toISOString()} - ${window.endsAt.toISOString()})`
    );
  }

  if (pmTask) {
    throw new AppError(
      409,
      "PM_LOCKOUT_ACTIVE",
      `Planning lockout is active due to PM task "${pmTask.title}" (${pmTask.status})`
    );
  }
}

function isLatePlannedWorkOrder(order: {
  status: WorkOrderStatus;
  dueAt: Date | null;
  scheduledStartAt: Date | null;
}): boolean {
  if (order.status !== WorkOrderStatus.planned) {
    return false;
  }

  const now = Date.now();
  if (order.dueAt && order.dueAt.getTime() < now) {
    return true;
  }

  if (order.scheduledStartAt && order.scheduledStartAt.getTime() < now) {
    return true;
  }

  return false;
}

export function mapWorkOrder(order: {
  id: string;
  line: string;
  machineId: string | null;
  orderCode: string;
  partNumber: string;
  description: string | null;
  targetQuantity: number;
  priority: number;
  plannedDurationMinutes: number | null;
  producedQuantity: number;
  scrapQuantity: number;
  status: WorkOrderStatus;
  scheduledStartAt: Date | null;
  scheduledEndAt: Date | null;
  dueAt: Date | null;
  schedulerNote: string | null;
  startedAt: Date | null;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  machine: { id: string; name: string; line: string } | null;
  createdBy: { id: string; displayName: string; email: string };
  startedBy: { id: string; displayName: string; email: string } | null;
  completedBy: { id: string; displayName: string; email: string } | null;
  operations: Array<{
    id: string;
    sequence: number;
    code: string;
    name: string;
    status: WorkOrderOperationStatus;
    assignedUser: { id: string; displayName: string; email: string } | null;
    startedAt: Date | null;
    completedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  }>;
}) {
  return {
    workOrderId: order.id,
    line: order.line,
    machineId: order.machineId,
    machine: order.machine,
    orderCode: order.orderCode,
    partNumber: order.partNumber,
    description: order.description,
    targetQuantity: order.targetQuantity,
    priority: order.priority,
    plannedDurationMinutes: order.plannedDurationMinutes,
    producedQuantity: order.producedQuantity,
    scrapQuantity: order.scrapQuantity,
    status: order.status,
    scheduledStartAt: order.scheduledStartAt,
    scheduledEndAt: order.scheduledEndAt,
    dueAt: order.dueAt,
    schedulerNote: order.schedulerNote,
    startedAt: order.startedAt,
    completedAt: order.completedAt,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    createdBy: order.createdBy,
    startedBy: order.startedBy,
    completedBy: order.completedBy,
    operations: order.operations.map((operation) => ({
      operationId: operation.id,
      sequence: operation.sequence,
      code: operation.code,
      name: operation.name,
      status: operation.status,
      assignedUser: operation.assignedUser,
      startedAt: operation.startedAt,
      completedAt: operation.completedAt,
      createdAt: operation.createdAt,
      updatedAt: operation.updatedAt
    }))
  };
}

function mapMesException(item: {
  id: string;
  line: string;
  machineId: string | null;
  workOrderId: string | null;
  type: string;
  severity: string;
  title: string;
  description: string | null;
  status: MesExceptionStatus;
  ackDueAt: Date | null;
  resolveDueAt: Date | null;
  escalationLevel: number;
  lastEscalatedAt: Date | null;
  acknowledgementNote: string | null;
  resolutionNote: string | null;
  acknowledgedAt: Date | null;
  resolvedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  raisedBy: { id: string; displayName: string; email: string };
  owner: { id: string; displayName: string; email: string } | null;
  acknowledgedBy: { id: string; displayName: string; email: string } | null;
  resolvedBy: { id: string; displayName: string; email: string } | null;
  ownerUserId: string | null;
  snoozedUntil: Date | null;
  snoozeReason: string | null;
}) {
  return {
    exceptionId: item.id,
    line: item.line,
    machineId: item.machineId,
    workOrderId: item.workOrderId,
    type: item.type,
    severity: item.severity,
    title: item.title,
    description: item.description,
    status: item.status,
    ackDueAt: item.ackDueAt,
    resolveDueAt: item.resolveDueAt,
    escalationLevel: item.escalationLevel,
    lastEscalatedAt: item.lastEscalatedAt,
    acknowledgementNote: item.acknowledgementNote,
    resolutionNote: item.resolutionNote,
    acknowledgedAt: item.acknowledgedAt,
    resolvedAt: item.resolvedAt,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    raisedBy: item.raisedBy,
    ownerUserId: item.ownerUserId,
    owner: item.owner,
    snoozedUntil: item.snoozedUntil,
    snoozeReason: item.snoozeReason,
    acknowledgedBy: item.acknowledgedBy,
    resolvedBy: item.resolvedBy
  };
}

function mapExceptionEscalationPolicy(item: {
  id: string;
  line: string;
  acknowledgeWithinMinutes: number;
  resolveWithinMinutes: number;
  escalationIntervalMinutes: number;
  escalationRoles: Prisma.JsonValue;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
  createdBy: { id: string; displayName: string; email: string };
  updatedBy: { id: string; displayName: string; email: string } | null;
}) {
  return {
    policyId: item.id,
    line: item.line,
    acknowledgeWithinMinutes: item.acknowledgeWithinMinutes,
    resolveWithinMinutes: item.resolveWithinMinutes,
    escalationIntervalMinutes: item.escalationIntervalMinutes,
    escalationRoles: normalizeEscalationRoles(item.escalationRoles),
    active: item.active,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    createdBy: item.createdBy,
    updatedBy: item.updatedBy
  };
}

function mapExceptionEscalationEvent(item: {
  id: string;
  exceptionId: string;
  line: string;
  reason: string;
  escalationLevel: number;
  escalatedToRole: string;
  dueAt: Date | null;
  metadata: unknown;
  createdAt: Date;
  triggeredBy: { id: string; displayName: string; email: string } | null;
  exception: {
    id: string;
    status: MesExceptionStatus;
    title: string;
    severity: string;
    line: string;
  };
}) {
  return {
    eventId: item.id,
    exceptionId: item.exceptionId,
    line: item.line,
    reason: item.reason,
    escalationLevel: item.escalationLevel,
    escalatedToRole: item.escalatedToRole,
    dueAt: item.dueAt,
    metadata: item.metadata,
    createdAt: item.createdAt,
    triggeredBy: item.triggeredBy,
    exception: {
      exceptionId: item.exception.id,
      status: item.exception.status,
      title: item.exception.title,
      severity: item.exception.severity,
      line: item.exception.line
    }
  };
}

function mapShiftHandoverEntry(item: {
  id: string;
  handoverId: string;
  line: string;
  category: string;
  priority: string;
  title: string;
  details: string | null;
  exceptionId: string | null;
  carriedForward: boolean;
  resolved: boolean;
  createdAt: Date;
  updatedAt: Date;
  createdBy: { id: string; displayName: string; email: string };
  exception: {
    id: string;
    status: MesExceptionStatus;
    title: string;
    severity: string;
    createdAt: Date;
  } | null;
}) {
  return {
    entryId: item.id,
    handoverId: item.handoverId,
    line: item.line,
    category: item.category,
    priority: item.priority,
    title: item.title,
    details: item.details,
    exceptionId: item.exceptionId,
    carriedForward: item.carriedForward,
    resolved: item.resolved,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    createdBy: item.createdBy,
    exception: item.exception
      ? {
        exceptionId: item.exception.id,
        status: item.exception.status,
        title: item.exception.title,
        severity: item.exception.severity,
        createdAt: item.exception.createdAt
      }
      : null
  };
}

function mapShiftHandover(item: {
  id: string;
  line: string;
  shiftCode: string;
  status: ShiftHandoverStatus;
  startedAt: Date;
  endedAt: Date;
  summary: string | null;
  sourceTemplateId: string | null;
  signedOffAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  createdBy: { id: string; displayName: string; email: string };
  signedOffBy: { id: string; displayName: string; email: string } | null;
  entries?: Array<{
    id: string;
    handoverId: string;
    line: string;
    category: string;
    priority: string;
    title: string;
    details: string | null;
    exceptionId: string | null;
    carriedForward: boolean;
    resolved: boolean;
    createdAt: Date;
    updatedAt: Date;
    createdBy: { id: string; displayName: string; email: string };
    exception: {
      id: string;
      status: MesExceptionStatus;
      title: string;
      severity: string;
      createdAt: Date;
    } | null;
  }>;
  _count?: {
    entries: number;
  };
}) {
  return {
    handoverId: item.id,
    line: item.line,
    shiftCode: item.shiftCode,
    status: item.status,
    startedAt: item.startedAt,
    endedAt: item.endedAt,
    summary: item.summary,
    sourceTemplateId: item.sourceTemplateId,
    signedOffAt: item.signedOffAt,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    createdBy: item.createdBy,
    signedOffBy: item.signedOffBy,
    entryCount: item._count?.entries ?? item.entries?.length ?? 0,
    entries: item.entries?.map(mapShiftHandoverEntry)
  };
}

function mapShiftHandoverTemplate(item: {
  id: string;
  line: string;
  name: string;
  shiftCode: string;
  durationMinutes: number;
  summaryTemplate: string | null;
  entryTemplates: Prisma.JsonValue | null;
  createdAt: Date;
  updatedAt: Date;
  createdBy: { id: string; displayName: string; email: string };
  updatedBy: { id: string; displayName: string; email: string } | null;
}) {
  const parsedEntryTemplates = Array.isArray(item.entryTemplates)
    ? item.entryTemplates.filter((entry) => Boolean(entry) && typeof entry === "object")
    : [];

  return {
    templateId: item.id,
    line: item.line,
    name: item.name,
    shiftCode: item.shiftCode,
    durationMinutes: item.durationMinutes,
    summaryTemplate: item.summaryTemplate,
    entryTemplates: parsedEntryTemplates,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    createdBy: item.createdBy,
    updatedBy: item.updatedBy
  };
}

function mapMesPlannerTemplate(item: {
  id: string;
  line: string;
  name: string;
  description: string | null;
  scheduleDefaults: Prisma.JsonValue;
  createdAt: Date;
  updatedAt: Date;
  createdBy: { id: string; displayName: string; email: string };
  updatedBy: { id: string; displayName: string; email: string } | null;
}) {
  return {
    templateId: item.id,
    line: item.line,
    name: item.name,
    description: item.description,
    scheduleDefaults: item.scheduleDefaults,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    createdBy: item.createdBy,
    updatedBy: item.updatedBy
  };
}

function mapUserPreference(item: {
  id: string;
  line: string;
  namespace: string;
  payload: Prisma.JsonValue;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    preferenceId: item.id,
    line: item.line,
    namespace: item.namespace,
    payload: item.payload,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt
  };
}

function normalizePreferencePayload(namespace: string, payload: Record<string, unknown>): Record<string, unknown> {
  if (namespace === "mes.exception.saved_filters") {
    return mesSavedFiltersPreferenceSchema.parse(payload);
  }

  if (namespace === "mes.dashboard.layout") {
    return mesDashboardLayoutPreferenceSchema.parse(payload);
  }

  return payload;
}

function mapChangeoverStandard(item: {
  id: string;
  line: string;
  machineId: string | null;
  name: string;
  description: string | null;
  expectedMinutes: number;
  steps: unknown;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
  createdBy: { id: string; displayName: string; email: string };
}) {
  const steps = Array.isArray(item.steps)
    ? item.steps.filter((step): step is string => typeof step === "string")
    : [];

  return {
    standardId: item.id,
    line: item.line,
    machineId: item.machineId,
    name: item.name,
    description: item.description,
    expectedMinutes: item.expectedMinutes,
    steps,
    active: item.active,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    createdBy: item.createdBy
  };
}

function mapChangeoverRun(item: {
  id: string;
  line: string;
  machineId: string | null;
  workOrderId: string | null;
  standardId: string | null;
  status: ChangeoverRunStatus;
  plannedStartAt: Date | null;
  startedAt: Date | null;
  endedAt: Date | null;
  expectedMinutes: number;
  actualMinutes: number | null;
  setupLossMinutes: number | null;
  note: string | null;
  createdAt: Date;
  updatedAt: Date;
  createdBy: { id: string; displayName: string; email: string };
  closedBy: { id: string; displayName: string; email: string } | null;
  standard: { id: string; name: string; expectedMinutes: number } | null;
}) {
  return {
    runId: item.id,
    line: item.line,
    machineId: item.machineId,
    workOrderId: item.workOrderId,
    standardId: item.standardId,
    status: item.status,
    plannedStartAt: item.plannedStartAt,
    startedAt: item.startedAt,
    endedAt: item.endedAt,
    expectedMinutes: item.expectedMinutes,
    actualMinutes: item.actualMinutes,
    setupLossMinutes: item.setupLossMinutes,
    note: item.note,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    createdBy: item.createdBy,
    closedBy: item.closedBy,
    standard: item.standard
      ? {
          standardId: item.standard.id,
          name: item.standard.name,
          expectedMinutes: item.standard.expectedMinutes
        }
      : null
  };
}

function mapMaintenanceWindow(item: {
  id: string;
  line: string;
  machineId: string | null;
  title: string;
  reason: string | null;
  startsAt: Date;
  endsAt: Date;
  status: MaintenanceWindowStatus;
  closedAt: Date | null;
  closureNote: string | null;
  createdAt: Date;
  updatedAt: Date;
  createdBy: { id: string; displayName: string; email: string };
  closedBy: { id: string; displayName: string; email: string } | null;
}) {
  return {
    windowId: item.id,
    line: item.line,
    machineId: item.machineId,
    title: item.title,
    reason: item.reason,
    startsAt: item.startsAt,
    endsAt: item.endsAt,
    status: item.status,
    closedAt: item.closedAt,
    closureNote: item.closureNote,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    createdBy: item.createdBy,
    closedBy: item.closedBy
  };
}

function mapPmTask(item: {
  id: string;
  line: string;
  machineId: string | null;
  title: string;
  description: string | null;
  dueAt: Date | null;
  status: PmTaskStatus;
  lockPlanning: boolean;
  resolvedAt: Date | null;
  resolutionNote: string | null;
  createdAt: Date;
  updatedAt: Date;
  createdBy: { id: string; displayName: string; email: string };
  resolvedBy: { id: string; displayName: string; email: string } | null;
}) {
  return {
    taskId: item.id,
    line: item.line,
    machineId: item.machineId,
    title: item.title,
    description: item.description,
    dueAt: item.dueAt,
    status: item.status,
    lockPlanning: item.lockPlanning,
    resolvedAt: item.resolvedAt,
    resolutionNote: item.resolutionNote,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    createdBy: item.createdBy,
    resolvedBy: item.resolvedBy
  };
}

export const mesRouter = Router();

mesRouter.get("/mes/kpis", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = mesKpiQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    if (query.machineId) {
      await assertMachineMatchesLine(query.machineId, query.line);
    }

    const snapshot = await fetchMesKpiSnapshot({
      line: query.line,
      machineId: query.machineId,
      windowMinutes: query.windowMinutes
    });

    res.status(200).json(snapshot);
  } catch (error) {
    next(error);
  }
});

mesRouter.post("/mes/work-orders", requirePermission("mes:plan"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = workOrderCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    if (body.machineId) {
      await assertMachineMatchesLine(body.machineId, body.line);
    }

    const sequences = new Set<number>();
    for (const operation of body.operations) {
      if (sequences.has(operation.sequence)) {
        throw new AppError(409, "DUPLICATE_OPERATION_SEQUENCE", `Duplicate operation sequence ${operation.sequence}`);
      }
      sequences.add(operation.sequence);

      if (operation.assignedUserId) {
        const eligible = await isUserEligibleForLine(operation.assignedUserId, body.line);
        if (!eligible) {
          throw new AppError(409, "ASSIGNEE_OUT_OF_SCOPE", `User ${operation.assignedUserId} does not have access to ${body.line}`);
        }
      }
    }

    await assertPlanningLockouts({
      line: body.line,
      machineId: body.machineId ?? null,
      scheduledStartAt: body.scheduledStartAt ?? null,
      scheduledEndAt: deriveScheduledEndAt(body.scheduledStartAt, body.plannedDurationMinutes)
    });

    const created = await prisma.$transaction(async (tx) => {
      const workOrder = await tx.workOrder.create({
        data: {
          line: body.line,
          machineId: body.machineId,
          orderCode: body.orderCode.trim(),
          partNumber: body.partNumber.trim(),
          description: body.description?.trim(),
          targetQuantity: body.targetQuantity,
          priority: body.priority,
          plannedDurationMinutes: body.plannedDurationMinutes,
          scheduledStartAt: body.scheduledStartAt,
          scheduledEndAt: deriveScheduledEndAt(body.scheduledStartAt, body.plannedDurationMinutes),
          dueAt: body.dueAt,
          schedulerNote: body.schedulerNote?.trim() || null,
          createdByUserId: auth.user.id,
          operations: {
            create: body.operations.map((operation) => ({
              sequence: operation.sequence,
              code: operation.code.trim(),
              name: operation.name.trim(),
              assignedUserId: operation.assignedUserId
            }))
          }
        },
        include: {
          machine: {
            select: {
              id: true,
              name: true,
              line: true
            }
          },
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          startedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          completedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          operations: {
            orderBy: { sequence: "asc" },
            include: {
              assignedUser: {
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

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "mes.work_order_created",
        entityType: "work_order",
        entityId: workOrder.id,
        metadata: {
          line: workOrder.line,
          machineId: workOrder.machineId,
          orderCode: workOrder.orderCode,
          targetQuantity: workOrder.targetQuantity,
          priority: workOrder.priority,
          plannedDurationMinutes: workOrder.plannedDurationMinutes,
          dueAt: workOrder.dueAt,
          operationCount: workOrder.operations.length
        }
      });

      return workOrder;
    });

    res.status(201).json(mapWorkOrder(created));
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/work-orders", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = workOrderListQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    const cursor = query.cursor
      ? decodeCursorToken(query.cursor, workOrderListCursorSchema)
      : null;

    if (query.machineId) {
      await assertMachineMatchesLine(query.machineId, query.line);
    }

    if (cursor) {
      const cursorOrder = await prisma.workOrder.findUnique({
        where: {
          id: cursor.workOrderId
        },
        select: {
          id: true,
          line: true
        }
      });
      if (!cursorOrder || cursorOrder.line !== query.line) {
        throw new AppError(400, "INVALID_CURSOR", "Cursor is invalid");
      }
    }

    const take = query.limit + 1;

    const items = await prisma.workOrder.findMany({
      where: buildWorkOrderListWhere({
        line: query.line,
        machineId: query.machineId,
        status: query.status
      }),
      orderBy: [
        { status: "asc" },
        { priority: "desc" },
        { dueAt: "asc" },
        { scheduledStartAt: "asc" },
        { createdAt: "desc" },
        { id: "desc" }
      ],
      take,
      ...(cursor
        ? {
          cursor: {
            id: cursor.workOrderId
          },
          skip: 1
        }
        : {}),
      include: workOrderBaseInclude
    });

    const hasMore = items.length > query.limit;
    const sliced = hasMore ? items.slice(0, query.limit) : items;
    const last = sliced[sliced.length - 1];
    const nextCursor = hasMore && last
      ? encodeCursorToken({
        workOrderId: last.id
      })
      : null;

    res.status(200).json({
      items: sliced.map(mapWorkOrder),
      page: {
        hasMore,
        nextCursor
      }
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/work-orders/:workOrderId", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const { workOrderId } = workOrderParamsSchema.parse(req.params);

    const workOrder = await prisma.workOrder.findUnique({
      where: { id: workOrderId },
      include: {
        ...workOrderBaseInclude,
        productionEvents: {
          orderBy: { occurredAt: "desc" },
          take: 50,
          include: {
            actor: {
              select: {
                id: true,
                displayName: true,
                email: true
              }
            }
          }
        },
        lotConsumptions: {
          orderBy: { consumedAt: "desc" },
          include: {
            lot: {
              select: {
                id: true,
                lotCode: true,
                partNumber: true
              }
            },
            actor: {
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

    if (!workOrder) {
      throw new AppError(404, "WORK_ORDER_NOT_FOUND", `Work order ${workOrderId} not found`);
    }

    assertLineScope(req, workOrder.line);

    res.status(200).json({
      ...mapWorkOrder(workOrder),
      productionEvents: workOrder.productionEvents.map((event) => ({
        eventId: event.id,
        type: event.type,
        quantity: event.quantity,
        note: event.note,
        metadata: event.metadata,
        occurredAt: event.occurredAt,
        machineId: event.machineId,
        actor: event.actor
      })),
      consumedLots: workOrder.lotConsumptions.map((consumption) => ({
        consumptionId: consumption.id,
        quantity: consumption.quantity,
        consumedAt: consumption.consumedAt,
        lot: consumption.lot,
        actor: consumption.actor
      }))
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.patch("/mes/work-orders/:workOrderId/status", requirePermission("mes:execute"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { workOrderId } = workOrderParamsSchema.parse(req.params);
    const body = workOrderStatusBodySchema.parse(req.body);

    const [workOrder, currentUser] = await Promise.all([
      prisma.workOrder.findUnique({
        where: { id: workOrderId },
        include: {
          machine: {
            select: {
              id: true,
              name: true,
              line: true
            }
          },
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          startedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          completedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          operations: {
            orderBy: { sequence: "asc" },
            include: {
              assignedUser: {
                select: {
                  id: true,
                  displayName: true,
                  email: true
                }
              }
            }
          }
        }
      }),
      prisma.user.findUnique({
        where: { id: auth.user.id },
        select: {
          authSecret: true
        }
      })
    ]);

    if (!workOrder) {
      throw new AppError(404, "WORK_ORDER_NOT_FOUND", `Work order ${workOrderId} not found`);
    }

    if (!currentUser) {
      throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    }

    assertLineScope(req, workOrder.line);

    if (!canTransitionStatus(workOrder.status, body.status, validWorkOrderTransitions)) {
      throw new AppError(409, "INVALID_WORK_ORDER_STATUS_TRANSITION", `Cannot transition ${workOrder.status} -> ${body.status}`);
    }

    if ((body.status === WorkOrderStatus.completed || body.status === WorkOrderStatus.cancelled) && workOrder.status !== body.status) {
      if (!body.credential) {
        throw new AppError(422, "MES_SIGNATURE_REQUIRED", "Credential is required to complete or cancel a work order");
      }

      const validCredential = await verifySecret(body.credential, currentUser.authSecret);
      if (!validCredential) {
        throw new AppError(401, "REAUTH_FAILED", "Signature re-authentication failed");
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.workOrder.update({
        where: { id: workOrderId },
        data: {
          status: body.status,
          startedAt:
            body.status === WorkOrderStatus.in_progress && !workOrder.startedAt
              ? new Date()
              : workOrder.startedAt,
          startedByUserId:
            body.status === WorkOrderStatus.in_progress && !workOrder.startedByUserId
              ? auth.user.id
              : workOrder.startedByUserId,
          completedAt:
            body.status === WorkOrderStatus.completed || body.status === WorkOrderStatus.cancelled
              ? new Date()
              : workOrder.completedAt,
          completedByUserId:
            body.status === WorkOrderStatus.completed || body.status === WorkOrderStatus.cancelled
              ? auth.user.id
              : workOrder.completedByUserId
        },
        include: {
          machine: {
            select: {
              id: true,
              name: true,
              line: true
            }
          },
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          startedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          completedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          operations: {
            orderBy: { sequence: "asc" },
            include: {
              assignedUser: {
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

      if ((body.status === WorkOrderStatus.completed || body.status === WorkOrderStatus.cancelled) && workOrder.status !== body.status) {
        const contentHash = sha256(JSON.stringify({
          workOrderId: next.id,
          status: next.status,
          targetQuantity: next.targetQuantity,
          producedQuantity: next.producedQuantity,
          scrapQuantity: next.scrapQuantity
        }));

        await tx.eSignature.create({
          data: {
            userId: auth.user.id,
            documentType: "work_order",
            documentId: next.id,
            documentVersion: 1,
            meaning: body.status === WorkOrderStatus.completed ? SignatureMeaning.COMPLETED_BY : SignatureMeaning.APPROVER,
            method: body.method ?? SignatureMethod.pin,
            ipAddress: req.ip ?? "unknown",
            deviceId: body.deviceId ?? "mes-console",
            contentHash,
            metadata: {
              orderCode: next.orderCode,
              status: next.status,
              reason: body.reason ?? null
            }
          }
        });
      }

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "mes.work_order_status_updated",
        entityType: "work_order",
        entityId: next.id,
        metadata: {
          fromStatus: workOrder.status,
          toStatus: next.status,
          reason: body.reason ?? null
        }
      });

      return next;
    });

    res.status(200).json(mapWorkOrder(updated));
  } catch (error) {
    next(error);
  }
});

mesRouter.patch(
  "/mes/work-orders/:workOrderId/operations/:operationId",
  requirePermission("mes:execute"),
  async (req, res, next) => {
    try {
      const auth = requireAuthContext(req);
      const { workOrderId, operationId } = operationParamsSchema.parse(req.params);
      const body = operationStatusBodySchema.parse(req.body);

      const operation = await prisma.workOrderOperation.findFirst({
        where: {
          id: operationId,
          workOrderId
        },
        include: {
          workOrder: {
            select: {
              id: true,
              line: true
            }
          },
          assignedUser: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          }
        }
      });

      if (!operation) {
        throw new AppError(404, "WORK_ORDER_OPERATION_NOT_FOUND", `Operation ${operationId} not found`);
      }

      assertLineScope(req, operation.workOrder.line);

      if (!canTransitionStatus(operation.status, body.status, validOperationTransitions)) {
        throw new AppError(409, "INVALID_OPERATION_STATUS_TRANSITION", `Cannot transition ${operation.status} -> ${body.status}`);
      }

      if (body.assignedUserId) {
        const eligible = await isUserEligibleForLine(body.assignedUserId, operation.workOrder.line);
        if (!eligible) {
          throw new AppError(409, "ASSIGNEE_OUT_OF_SCOPE", `User ${body.assignedUserId} does not have access to ${operation.workOrder.line}`);
        }
      }

      const updated = await prisma.$transaction(async (tx) => {
        const next = await tx.workOrderOperation.update({
          where: { id: operation.id },
          data: {
            status: body.status,
            assignedUserId: body.assignedUserId === undefined ? undefined : body.assignedUserId,
            startedAt:
              body.status === WorkOrderOperationStatus.in_progress && !operation.startedAt
                ? new Date()
                : operation.startedAt,
            completedAt:
              body.status === WorkOrderOperationStatus.completed || body.status === WorkOrderOperationStatus.skipped
                ? new Date()
                : operation.completedAt
          },
          include: {
            assignedUser: {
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
          action: "mes.work_order_operation_updated",
          entityType: "work_order_operation",
          entityId: next.id,
          metadata: {
            workOrderId: next.workOrderId,
            fromStatus: operation.status,
            toStatus: next.status,
            assignedUserId: next.assignedUserId
          }
        });

        return next;
      });

      res.status(200).json({
        operationId: updated.id,
        workOrderId: updated.workOrderId,
        sequence: updated.sequence,
        code: updated.code,
        name: updated.name,
        status: updated.status,
        assignedUser: updated.assignedUser,
        startedAt: updated.startedAt,
        completedAt: updated.completedAt,
        createdAt: updated.createdAt,
        updatedAt: updated.updatedAt
      });
    } catch (error) {
      next(error);
    }
  }
);

mesRouter.post("/mes/work-orders/:workOrderId/events", requirePermission("mes:execute"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { workOrderId } = workOrderParamsSchema.parse(req.params);
    const body = productionEventBodySchema.parse(req.body);

    const workOrder = await prisma.workOrder.findUnique({
      where: { id: workOrderId },
      select: {
        id: true,
        line: true,
        machineId: true,
        status: true,
        producedQuantity: true,
        scrapQuantity: true
      }
    });

    if (!workOrder) {
      throw new AppError(404, "WORK_ORDER_NOT_FOUND", `Work order ${workOrderId} not found`);
    }

    assertLineScope(req, workOrder.line);

    if (body.machineId) {
      await assertMachineMatchesLine(body.machineId, workOrder.line);
    }

    if ((body.type === ProductionEventType.good_count || body.type === ProductionEventType.scrap_count) && !body.quantity) {
      throw new AppError(422, "EVENT_QUANTITY_REQUIRED", "Quantity is required for good_count and scrap_count events");
    }

    const updated = await prisma.$transaction(async (tx) => {
      const event = await tx.productionEvent.create({
        data: {
          workOrderId: workOrder.id,
          line: workOrder.line,
          machineId: body.machineId ?? workOrder.machineId,
          actorUserId: auth.user.id,
          type: body.type,
          quantity: body.quantity,
          note: body.note?.trim(),
          metadata: body.metadata as Prisma.InputJsonValue | undefined,
          occurredAt: body.occurredAt ?? new Date()
        }
      });

      let nextProduced = workOrder.producedQuantity;
      let nextScrap = workOrder.scrapQuantity;

      if (event.type === ProductionEventType.good_count) {
        nextProduced += event.quantity ?? 0;
      }

      if (event.type === ProductionEventType.scrap_count) {
        nextScrap += event.quantity ?? 0;
      }

      const order = await tx.workOrder.update({
        where: { id: workOrder.id },
        data: {
          producedQuantity: nextProduced,
          scrapQuantity: nextScrap
        },
        include: {
          machine: {
            select: {
              id: true,
              name: true,
              line: true
            }
          },
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          startedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          completedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          operations: {
            orderBy: { sequence: "asc" },
            include: {
              assignedUser: {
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

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "mes.production_event_logged",
        entityType: "work_order",
        entityId: workOrder.id,
        metadata: {
          eventId: event.id,
          type: event.type,
          quantity: event.quantity,
          producedQuantity: order.producedQuantity,
          scrapQuantity: order.scrapQuantity
        }
      });

      return {
        event,
        order
      };
    });

    res.status(201).json({
      event: {
        eventId: updated.event.id,
        workOrderId: updated.event.workOrderId,
        line: updated.event.line,
        machineId: updated.event.machineId,
        actorUserId: updated.event.actorUserId,
        type: updated.event.type,
        quantity: updated.event.quantity,
        note: updated.event.note,
        metadata: updated.event.metadata,
        occurredAt: updated.event.occurredAt,
        createdAt: updated.event.createdAt
      },
      workOrder: mapWorkOrder(updated.order)
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.post("/mes/downtime-events", requirePermission("mes:execute"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = downtimeCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    if (body.machineId) {
      await assertMachineMatchesLine(body.machineId, body.line);
    }

    if (body.workOrderId) {
      const workOrder = await prisma.workOrder.findUnique({
        where: { id: body.workOrderId },
        select: {
          id: true,
          line: true
        }
      });

      if (!workOrder) {
        throw new AppError(404, "WORK_ORDER_NOT_FOUND", `Work order ${body.workOrderId} not found`);
      }

      if (workOrder.line !== body.line) {
        throw new AppError(409, "WORK_ORDER_LINE_MISMATCH", `Work order ${body.workOrderId} is assigned to ${workOrder.line}, not ${body.line}`);
      }
    }

    const startedAt = body.startedAt ?? new Date();
    const endedAt = body.endedAt;
    if (endedAt && endedAt < startedAt) {
      throw new AppError(422, "INVALID_DOWNTIME_WINDOW", "endedAt must be greater than or equal to startedAt");
    }

    const created = await prisma.$transaction(async (tx) => {
      const downtime = await tx.downtimeEvent.create({
        data: {
          line: body.line,
          machineId: body.machineId,
          workOrderId: body.workOrderId,
          reasonCode: body.reasonCode.trim(),
          comment: body.comment?.trim(),
          startedAt,
          endedAt,
          createdByUserId: auth.user.id
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "mes.downtime_created",
        entityType: "downtime_event",
        entityId: downtime.id,
        metadata: {
          line: downtime.line,
          machineId: downtime.machineId,
          workOrderId: downtime.workOrderId,
          reasonCode: downtime.reasonCode
        }
      });

      return downtime;
    });

    res.status(201).json({
      eventId: created.id,
      line: created.line,
      machineId: created.machineId,
      workOrderId: created.workOrderId,
      reasonCode: created.reasonCode,
      comment: created.comment,
      startedAt: created.startedAt,
      endedAt: created.endedAt,
      createdByUserId: created.createdByUserId,
      createdAt: created.createdAt,
      updatedAt: created.updatedAt
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.patch("/mes/downtime-events/:eventId/close", requirePermission("mes:execute"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { eventId } = downtimeCloseParamsSchema.parse(req.params);
    const body = downtimeCloseBodySchema.parse(req.body);

    const event = await prisma.downtimeEvent.findUnique({
      where: { id: eventId }
    });

    if (!event) {
      throw new AppError(404, "DOWNTIME_EVENT_NOT_FOUND", `Downtime event ${eventId} not found`);
    }

    assertLineScope(req, event.line);

    const endedAt = body.endedAt ?? new Date();
    if (endedAt < event.startedAt) {
      throw new AppError(422, "INVALID_DOWNTIME_WINDOW", "endedAt must be greater than or equal to startedAt");
    }

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.downtimeEvent.update({
        where: { id: event.id },
        data: {
          endedAt,
          comment: body.comment === undefined ? event.comment : body.comment.trim()
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "mes.downtime_closed",
        entityType: "downtime_event",
        entityId: next.id,
        metadata: {
          line: next.line,
          endedAt: next.endedAt
        }
      });

      return next;
    });

    res.status(200).json({
      eventId: updated.id,
      line: updated.line,
      machineId: updated.machineId,
      workOrderId: updated.workOrderId,
      reasonCode: updated.reasonCode,
      comment: updated.comment,
      startedAt: updated.startedAt,
      endedAt: updated.endedAt,
      createdByUserId: updated.createdByUserId,
      createdAt: updated.createdAt,
      updatedAt: updated.updatedAt
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/oee/summary", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = oeeQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    if (query.machineId) {
      await assertMachineMatchesLine(query.machineId, query.line);
    }

    const now = new Date();
    const windowStart = new Date(now.getTime() - query.windowMinutes * 60_000);

    const [productionTotals, downtimeEvents, targetAggregate] = await Promise.all([
      prisma.productionEvent.groupBy({
        by: ["type"],
        where: {
          line: query.line,
          machineId: query.machineId,
          occurredAt: {
            gte: windowStart
          },
          type: {
            in: [ProductionEventType.good_count, ProductionEventType.scrap_count]
          }
        },
        _sum: {
          quantity: true
        }
      }),
      prisma.downtimeEvent.findMany({
        where: {
          line: query.line,
          machineId: query.machineId,
          startedAt: {
            lt: now
          },
          OR: [
            { endedAt: null },
            {
              endedAt: {
                gt: windowStart
              }
            }
          ]
        },
        select: {
          startedAt: true,
          endedAt: true,
          reasonCode: true
        }
      }),
      prisma.workOrder.aggregate({
        _sum: {
          targetQuantity: true
        },
        where: {
          line: query.line,
          machineId: query.machineId,
          OR: [
            { status: WorkOrderStatus.in_progress },
            { startedAt: { gte: windowStart } },
            { completedAt: { gte: windowStart } }
          ]
        }
      })
    ]);

    let goodCount = 0;
    let scrapCount = 0;
    for (const item of productionTotals) {
      if (item.type === ProductionEventType.good_count) {
        goodCount += item._sum.quantity ?? 0;
      } else if (item.type === ProductionEventType.scrap_count) {
        scrapCount += item._sum.quantity ?? 0;
      }
    }

    let downtimeMinutes = 0;
    for (const event of downtimeEvents) {
      const startMs = Math.max(event.startedAt.getTime(), windowStart.getTime());
      const endMs = Math.min((event.endedAt ?? now).getTime(), now.getTime());
      if (endMs > startMs) {
        downtimeMinutes += (endMs - startMs) / 60_000;
      }
    }

    const totalCount = goodCount + scrapCount;
    const totalTarget = targetAggregate._sum.targetQuantity ?? 0;

    const availability = Math.max(0, Math.min(1, (query.windowMinutes - downtimeMinutes) / query.windowMinutes));
    const performance = totalTarget > 0 ? Math.max(0, Math.min(1, totalCount / totalTarget)) : (totalCount > 0 ? 1 : 0);
    const quality = totalCount > 0 ? goodCount / totalCount : 1;
    const oee = availability * performance * quality;

    res.status(200).json({
      line: query.line,
      machineId: query.machineId ?? null,
      windowMinutes: query.windowMinutes,
      capturedAt: now,
      counts: {
        good: goodCount,
        scrap: scrapCount,
        total: totalCount,
        target: totalTarget
      },
      downtime: {
        minutes: Number(downtimeMinutes.toFixed(2)),
        events: downtimeEvents.length
      },
      factors: {
        availability: Number(availability.toFixed(4)),
        performance: Number(performance.toFixed(4)),
        quality: Number(quality.toFixed(4))
      },
      percentages: {
        availability: Number((availability * 100).toFixed(2)),
        performance: Number((performance * 100).toFixed(2)),
        quality: Number((quality * 100).toFixed(2)),
        oee: Number((oee * 100).toFixed(2))
      }
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.post("/mes/quality-checks", requirePermission("mes:execute"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = qualityCheckCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    if (body.machineId) {
      await assertMachineMatchesLine(body.machineId, body.line);
    }

    if (body.workOrderId) {
      const workOrder = await prisma.workOrder.findUnique({
        where: { id: body.workOrderId },
        select: {
          id: true,
          line: true
        }
      });

      if (!workOrder) {
        throw new AppError(404, "WORK_ORDER_NOT_FOUND", `Work order ${body.workOrderId} not found`);
      }

      if (workOrder.line !== body.line) {
        throw new AppError(409, "WORK_ORDER_LINE_MISMATCH", `Work order ${body.workOrderId} is assigned to ${workOrder.line}, not ${body.line}`);
      }
    }

    const created = await prisma.$transaction(async (tx) => {
      const qualityCheck = await tx.qualityCheck.create({
        data: {
          line: body.line,
          machineId: body.machineId,
          workOrderId: body.workOrderId,
          checkpoint: body.checkpoint.trim(),
          result: body.result,
          measuredValue: body.measuredValue,
          measuredUnit: body.measuredUnit?.trim(),
          note: body.note?.trim(),
          createdByUserId: auth.user.id
        },
        include: {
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
        action: "mes.quality_check_logged",
        entityType: "quality_check",
        entityId: qualityCheck.id,
        metadata: {
          line: qualityCheck.line,
          machineId: qualityCheck.machineId,
          result: qualityCheck.result
        }
      });

      return qualityCheck;
    });

    res.status(201).json({
      checkId: created.id,
      line: created.line,
      machineId: created.machineId,
      workOrderId: created.workOrderId,
      checkpoint: created.checkpoint,
      result: created.result,
      measuredValue: created.measuredValue,
      measuredUnit: created.measuredUnit,
      note: created.note,
      checkedAt: created.checkedAt,
      createdAt: created.createdAt,
      createdBy: created.createdBy
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/quality-checks", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = qualityCheckListQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    if (query.machineId) {
      await assertMachineMatchesLine(query.machineId, query.line);
    }

    const items = await prisma.qualityCheck.findMany({
      where: {
        line: query.line,
        machineId: query.machineId,
        workOrderId: query.workOrderId,
        result: query.result
      },
      orderBy: { checkedAt: "desc" },
      take: query.limit,
      include: {
        createdBy: {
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
        checkId: item.id,
        line: item.line,
        machineId: item.machineId,
        workOrderId: item.workOrderId,
        checkpoint: item.checkpoint,
        result: item.result,
        measuredValue: item.measuredValue,
        measuredUnit: item.measuredUnit,
        note: item.note,
        checkedAt: item.checkedAt,
        createdAt: item.createdAt,
        createdBy: item.createdBy
      }))
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.post("/mes/nonconformances", requirePermission("mes:execute"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = nonconformanceCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    if (body.machineId) {
      await assertMachineMatchesLine(body.machineId, body.line);
    }

    if (body.workOrderId) {
      const workOrder = await prisma.workOrder.findUnique({
        where: { id: body.workOrderId },
        select: {
          line: true
        }
      });
      if (!workOrder) {
        throw new AppError(404, "WORK_ORDER_NOT_FOUND", `Work order ${body.workOrderId} not found`);
      }
      if (workOrder.line !== body.line) {
        throw new AppError(409, "WORK_ORDER_LINE_MISMATCH", `Work order ${body.workOrderId} is assigned to ${workOrder.line}, not ${body.line}`);
      }
    }

    if (body.lotId) {
      const lot = await prisma.materialLot.findUnique({
        where: { id: body.lotId },
        select: {
          line: true
        }
      });
      if (!lot) {
        throw new AppError(404, "LOT_NOT_FOUND", `Material lot ${body.lotId} not found`);
      }
      if (lot.line !== body.line) {
        throw new AppError(409, "LOT_LINE_MISMATCH", `Lot ${body.lotId} is assigned to ${lot.line}, not ${body.line}`);
      }
    }

    const created = await prisma.$transaction(async (tx) => {
      const nonconformance = await tx.nonconformance.create({
        data: {
          line: body.line,
          machineId: body.machineId,
          workOrderId: body.workOrderId,
          lotId: body.lotId,
          category: body.category.trim(),
          severity: body.severity.trim(),
          description: body.description.trim(),
          createdByUserId: auth.user.id
        },
        include: {
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          resolvedBy: {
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
        action: "mes.nonconformance_created",
        entityType: "nonconformance",
        entityId: nonconformance.id,
        metadata: {
          line: nonconformance.line,
          machineId: nonconformance.machineId,
          workOrderId: nonconformance.workOrderId,
          lotId: nonconformance.lotId,
          severity: nonconformance.severity
        }
      });

      return nonconformance;
    });

    res.status(201).json({
      nonconformanceId: created.id,
      line: created.line,
      machineId: created.machineId,
      workOrderId: created.workOrderId,
      lotId: created.lotId,
      category: created.category,
      severity: created.severity,
      status: created.status,
      description: created.description,
      disposition: created.disposition,
      resolvedAt: created.resolvedAt,
      createdAt: created.createdAt,
      updatedAt: created.updatedAt,
      createdBy: created.createdBy,
      resolvedBy: created.resolvedBy
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/nonconformances", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = nonconformanceListQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    if (query.machineId) {
      await assertMachineMatchesLine(query.machineId, query.line);
    }

    const items = await prisma.nonconformance.findMany({
      where: {
        line: query.line,
        status: query.status,
        machineId: query.machineId,
        workOrderId: query.workOrderId,
        lotId: query.lotId
      },
      orderBy: { createdAt: "desc" },
      take: query.limit,
      include: {
        createdBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        resolvedBy: {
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
        nonconformanceId: item.id,
        line: item.line,
        machineId: item.machineId,
        workOrderId: item.workOrderId,
        lotId: item.lotId,
        category: item.category,
        severity: item.severity,
        status: item.status,
        description: item.description,
        disposition: item.disposition,
        resolvedAt: item.resolvedAt,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
        createdBy: item.createdBy,
        resolvedBy: item.resolvedBy
      }))
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.patch("/mes/nonconformances/:nonconformanceId/status", requirePermission("mes:manage"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { nonconformanceId } = nonconformanceParamsSchema.parse(req.params);
    const body = nonconformanceStatusBodySchema.parse(req.body);

    const existing = await prisma.nonconformance.findUnique({
      where: { id: nonconformanceId }
    });

    if (!existing) {
      throw new AppError(404, "NONCONFORMANCE_NOT_FOUND", `Nonconformance ${nonconformanceId} not found`);
    }

    assertLineScope(req, existing.line);

    if (!canTransitionStatus(existing.status, body.status, validNonconformanceTransitions)) {
      throw new AppError(409, "INVALID_NONCONFORMANCE_STATUS_TRANSITION", `Cannot transition ${existing.status} -> ${body.status}`);
    }

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.nonconformance.update({
        where: { id: existing.id },
        data: {
          status: body.status,
          disposition: body.disposition === undefined ? existing.disposition : body.disposition?.trim(),
          resolvedAt:
            body.status === NonconformanceStatus.resolved || body.status === NonconformanceStatus.closed
              ? new Date()
              : existing.resolvedAt,
          resolvedByUserId:
            body.status === NonconformanceStatus.resolved || body.status === NonconformanceStatus.closed
              ? auth.user.id
              : existing.resolvedByUserId
        },
        include: {
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          resolvedBy: {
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
        action: "mes.nonconformance_status_updated",
        entityType: "nonconformance",
        entityId: next.id,
        metadata: {
          fromStatus: existing.status,
          toStatus: next.status,
          disposition: next.disposition
        }
      });

      return next;
    });

    res.status(200).json({
      nonconformanceId: updated.id,
      line: updated.line,
      machineId: updated.machineId,
      workOrderId: updated.workOrderId,
      lotId: updated.lotId,
      category: updated.category,
      severity: updated.severity,
      status: updated.status,
      description: updated.description,
      disposition: updated.disposition,
      resolvedAt: updated.resolvedAt,
      createdAt: updated.createdAt,
      updatedAt: updated.updatedAt,
      createdBy: updated.createdBy,
      resolvedBy: updated.resolvedBy
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.post("/mes/exceptions", requirePermission("mes:execute"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = mesExceptionCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    if (body.machineId) {
      await assertMachineMatchesLine(body.machineId, body.line);
    }

    if (body.workOrderId) {
      const workOrder = await prisma.workOrder.findUnique({
        where: { id: body.workOrderId },
        select: {
          line: true
        }
      });
      if (!workOrder) {
        throw new AppError(404, "WORK_ORDER_NOT_FOUND", `Work order ${body.workOrderId} not found`);
      }
      if (workOrder.line !== body.line) {
        throw new AppError(409, "WORK_ORDER_LINE_MISMATCH", `Work order ${body.workOrderId} is assigned to ${workOrder.line}, not ${body.line}`);
      }
    }

    const policy = await prisma.exceptionEscalationPolicy.findUnique({
      where: {
        line: body.line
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

    const created = await prisma.$transaction(async (tx) => {
      const mesException = await tx.mesException.create({
        data: {
          line: body.line,
          machineId: body.machineId,
          workOrderId: body.workOrderId,
          type: body.type.trim().toLowerCase(),
          severity: body.severity,
          title: body.title.trim(),
          description: body.description?.trim(),
          raisedByUserId: auth.user.id,
          ackDueAt,
          resolveDueAt
        },
        include: {
          raisedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          owner: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          acknowledgedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          resolvedBy: {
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

    res.status(201).json(mapMesException(created));
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/exceptions", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = mesExceptionListQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    if (query.cursor && query.sort !== "createdAt") {
      throw new AppError(400, "CURSOR_SORT_NOT_SUPPORTED", "Cursor pagination is only supported when sort=createdAt");
    }

    const cursor = query.cursor
      ? decodeCursorToken(query.cursor, mesExceptionCursorSchema)
      : null;

    if (query.machineId) {
      await assertMachineMatchesLine(query.machineId, query.line);
    }

    const where = buildMesExceptionListWhere({
      line: query.line,
      status: query.status,
      machineId: query.machineId,
      workOrderId: query.workOrderId,
      ownerUserId: query.ownerUserId,
      includeSnoozed: query.includeSnoozed,
      search: query.search,
      cursor
    });
    const orderBy = buildMesExceptionOrderBy(query.sort);
    const take = buildMesExceptionTake(query.sort, query.limit);

    let items = await prisma.mesException.findMany({
      where,
      orderBy,
      take,
      include: mesExceptionInclude
    });

    if (query.sort === "severity") {
      items = items
        .slice()
        .sort((left, right) => compareExceptionSeverity(left.severity, right.severity) || right.createdAt.getTime() - left.createdAt.getTime());
    }

    const hasMore = query.sort === "createdAt" && items.length > query.limit;
    const sliced = hasMore ? items.slice(0, query.limit) : items;
    const last = sliced[sliced.length - 1];
    const nextCursor = hasMore && last
      ? encodeCursorToken({
        createdAt: last.createdAt.toISOString(),
        exceptionId: last.id
      })
      : null;

    res.status(200).json({
      items: sliced.map(mapMesException),
      page: {
        hasMore,
        nextCursor
      }
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.patch("/mes/exceptions/:exceptionId/acknowledge", requirePermission("mes:execute"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { exceptionId } = mesExceptionParamsSchema.parse(req.params);
    const body = mesExceptionAcknowledgeBodySchema.parse(req.body);

    const existing = await prisma.mesException.findUnique({
      where: { id: exceptionId }
    });

    if (!existing) {
      throw new AppError(404, "MES_EXCEPTION_NOT_FOUND", `MES exception ${exceptionId} not found`);
    }

    assertLineScope(req, existing.line);

    if (!canTransitionStatus(existing.status, MesExceptionStatus.acknowledged, validMesExceptionTransitions)) {
      throw new AppError(409, "INVALID_MES_EXCEPTION_STATUS_TRANSITION", `Cannot transition ${existing.status} -> acknowledged`);
    }

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.mesException.update({
        where: { id: existing.id },
        data: {
          status: MesExceptionStatus.acknowledged,
          acknowledgedAt: new Date(),
          acknowledgedByUserId: auth.user.id,
          acknowledgementNote:
            body.acknowledgementNote === undefined
              ? existing.acknowledgementNote
              : (body.acknowledgementNote.trim() || null)
        },
        include: {
          raisedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          owner: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          acknowledgedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          resolvedBy: {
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

    res.status(200).json(mapMesException(updated));
  } catch (error) {
    next(error);
  }
});

mesRouter.patch("/mes/exceptions/:exceptionId/resolve", requirePermission("mes:manage"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { exceptionId } = mesExceptionParamsSchema.parse(req.params);
    const body = mesExceptionResolveBodySchema.parse(req.body);

    const existing = await prisma.mesException.findUnique({
      where: { id: exceptionId }
    });

    if (!existing) {
      throw new AppError(404, "MES_EXCEPTION_NOT_FOUND", `MES exception ${exceptionId} not found`);
    }

    assertLineScope(req, existing.line);

    if (!canTransitionStatus(existing.status, MesExceptionStatus.resolved, validMesExceptionTransitions)) {
      throw new AppError(409, "INVALID_MES_EXCEPTION_STATUS_TRANSITION", `Cannot transition ${existing.status} -> resolved`);
    }

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.mesException.update({
        where: { id: existing.id },
        data: {
          status: MesExceptionStatus.resolved,
          resolvedAt: new Date(),
          resolvedByUserId: auth.user.id,
          resolutionNote: body.resolutionNote.trim()
        },
        include: {
          raisedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          owner: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          acknowledgedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          resolvedBy: {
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

    res.status(200).json(mapMesException(updated));
  } catch (error) {
    next(error);
  }
});

mesRouter.patch("/mes/exceptions/:exceptionId/owner", requirePermission("mes:manage"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { exceptionId } = mesExceptionParamsSchema.parse(req.params);
    const body = mesExceptionOwnerBodySchema.parse(req.body);

    const existing = await prisma.mesException.findUnique({
      where: {
        id: exceptionId
      }
    });

    if (!existing) {
      throw new AppError(404, "MES_EXCEPTION_NOT_FOUND", `MES exception ${exceptionId} not found`);
    }

    assertLineScope(req, existing.line);

    if (body.ownerUserId) {
      const eligible = await isUserEligibleForLine(body.ownerUserId, existing.line);
      if (!eligible) {
        throw new AppError(409, "OWNER_SCOPE_MISMATCH", "Owner must have access to the exception line");
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.mesException.update({
        where: {
          id: existing.id
        },
        data: {
          ownerUserId: body.ownerUserId
        },
        include: {
          raisedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          owner: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          acknowledgedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          resolvedBy: {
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

    res.status(200).json(mapMesException(updated));
  } catch (error) {
    next(error);
  }
});

mesRouter.patch("/mes/exceptions/:exceptionId/snooze", requirePermission("mes:execute"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { exceptionId } = mesExceptionParamsSchema.parse(req.params);
    const body = mesExceptionSnoozeBodySchema.parse(req.body);

    const existing = await prisma.mesException.findUnique({
      where: {
        id: exceptionId
      }
    });

    if (!existing) {
      throw new AppError(404, "MES_EXCEPTION_NOT_FOUND", `MES exception ${exceptionId} not found`);
    }

    assertLineScope(req, existing.line);

    if (existing.status === MesExceptionStatus.resolved) {
      throw new AppError(409, "MES_EXCEPTION_ALREADY_RESOLVED", "Cannot snooze a resolved exception");
    }

    const now = new Date();
    let snoozedUntil: Date | null = null;
    let snoozeReason: string | null = null;
    if (!body.clear) {
      if (body.snoozedUntil) {
        if (body.snoozedUntil <= now) {
          throw new AppError(422, "INVALID_SNOOZE_UNTIL", "snoozedUntil must be in the future");
        }
        snoozedUntil = body.snoozedUntil;
      } else {
        snoozedUntil = await resolveSnoozeUntilFromNextShift(existing.line, now);
      }

      snoozeReason = body.snoozeReason?.trim() || (body.toNextShift || !body.snoozedUntil ? "Snoozed to next shift." : null);
    }

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.mesException.update({
        where: {
          id: existing.id
        },
        data: {
          snoozedUntil,
          snoozeReason
        },
        include: {
          raisedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          owner: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          acknowledgedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          resolvedBy: {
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
        action: "mes.exception_snoozed",
        entityType: "mes_exception",
        entityId: next.id,
        metadata: {
          previousSnoozedUntil: existing.snoozedUntil,
          snoozedUntil: next.snoozedUntil,
          snoozeReason: next.snoozeReason,
          cleared: body.clear ?? false
        }
      });

      return next;
    });

    res.status(200).json(mapMesException(updated));
  } catch (error) {
    next(error);
  }
});

mesRouter.post("/mes/exceptions/bulk/acknowledge", requirePermission("mes:execute"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = mesExceptionBulkAcknowledgeBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    const uniqueIds = Array.from(new Set(body.exceptionIds));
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

    const results: Array<{
      exceptionId: string;
      success: boolean;
      error?: { code: string; message: string };
      exception?: ReturnType<typeof mapMesException>;
    }> = [];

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

      if (existing.line !== body.line) {
        results.push({
          exceptionId,
          success: false,
          error: {
            code: "MES_EXCEPTION_LINE_MISMATCH",
            message: `MES exception ${exceptionId} is assigned to ${existing.line}, not ${body.line}`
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
            acknowledgedByUserId: auth.user.id,
            acknowledgementNote:
              body.acknowledgementNote === undefined
                ? existing.acknowledgementNote
                : (body.acknowledgementNote.trim() || null)
          },
          include: {
            raisedBy: {
              select: {
                id: true,
                displayName: true,
                email: true
              }
            },
            owner: {
              select: {
                id: true,
                displayName: true,
                email: true
              }
            },
            acknowledgedBy: {
              select: {
                id: true,
                displayName: true,
                email: true
              }
            },
            resolvedBy: {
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
        exception: mapMesException(updated)
      });
    }

    const successCount = results.filter((item) => item.success).length;
    res.status(200).json({
      line: body.line,
      summary: {
        total: results.length,
        success: successCount,
        failed: results.length - successCount
      },
      results
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.post("/mes/exceptions/bulk/resolve", requirePermission("mes:manage"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = mesExceptionBulkResolveBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    const uniqueIds = Array.from(new Set(body.exceptionIds));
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

    const results: Array<{
      exceptionId: string;
      success: boolean;
      error?: { code: string; message: string };
      exception?: ReturnType<typeof mapMesException>;
    }> = [];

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

      if (existing.line !== body.line) {
        results.push({
          exceptionId,
          success: false,
          error: {
            code: "MES_EXCEPTION_LINE_MISMATCH",
            message: `MES exception ${exceptionId} is assigned to ${existing.line}, not ${body.line}`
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
            resolvedByUserId: auth.user.id,
            resolutionNote: body.resolutionNote.trim()
          },
          include: {
            raisedBy: {
              select: {
                id: true,
                displayName: true,
                email: true
              }
            },
            owner: {
              select: {
                id: true,
                displayName: true,
                email: true
              }
            },
            acknowledgedBy: {
              select: {
                id: true,
                displayName: true,
                email: true
              }
            },
            resolvedBy: {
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
        exception: mapMesException(updated)
      });
    }

    const successCount = results.filter((item) => item.success).length;
    res.status(200).json({
      line: body.line,
      summary: {
        total: results.length,
        success: successCount,
        failed: results.length - successCount
      },
      results
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/exception-escalation-policy", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = exceptionEscalationPolicyQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    const policy = await prisma.exceptionEscalationPolicy.findUnique({
      where: {
        line: query.line
      },
      include: {
        createdBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        updatedBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        }
      }
    });

    if (!policy) {
      res.status(200).json(buildDefaultEscalationPolicy(query.line));
      return;
    }

    res.status(200).json(mapExceptionEscalationPolicy(policy));
  } catch (error) {
    next(error);
  }
});

mesRouter.put("/mes/exception-escalation-policy", requirePermission("mes:manage"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = exceptionEscalationPolicyUpsertBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    const normalizedRoles = Array.from(new Set(body.escalationRoles.map((role) => role.trim().toLowerCase())));

    const updated = await prisma.$transaction(async (tx) => {
      const policy = await tx.exceptionEscalationPolicy.upsert({
        where: {
          line: body.line
        },
        create: {
          line: body.line,
          acknowledgeWithinMinutes: body.acknowledgeWithinMinutes,
          resolveWithinMinutes: body.resolveWithinMinutes,
          escalationIntervalMinutes: body.escalationIntervalMinutes,
          escalationRoles: normalizedRoles as Prisma.InputJsonValue,
          active: body.active,
          createdByUserId: auth.user.id,
          updatedByUserId: auth.user.id
        },
        update: {
          acknowledgeWithinMinutes: body.acknowledgeWithinMinutes,
          resolveWithinMinutes: body.resolveWithinMinutes,
          escalationIntervalMinutes: body.escalationIntervalMinutes,
          escalationRoles: normalizedRoles as Prisma.InputJsonValue,
          active: body.active,
          updatedByUserId: auth.user.id
        },
        include: {
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          updatedBy: {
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

    res.status(200).json(mapExceptionEscalationPolicy(updated));
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/exceptions/escalations", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = exceptionEscalationListQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    if (query.exceptionId) {
      const existing = await prisma.mesException.findUnique({
        where: {
          id: query.exceptionId
        },
        select: {
          line: true
        }
      });

      if (!existing) {
        throw new AppError(404, "MES_EXCEPTION_NOT_FOUND", `MES exception ${query.exceptionId} not found`);
      }

      if (existing.line !== query.line) {
        throw new AppError(
          409,
          "MES_EXCEPTION_LINE_MISMATCH",
          `MES exception ${query.exceptionId} is assigned to ${existing.line}, not ${query.line}`
        );
      }
    }

    const items = await prisma.exceptionEscalationEvent.findMany({
      where: {
        line: query.line,
        exceptionId: query.exceptionId
      },
      orderBy: {
        createdAt: "desc"
      },
      take: query.limit,
      include: {
        triggeredBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
            exception: {
              select: {
                id: true,
                status: true,
                title: true,
                severity: true,
                createdAt: true,
                line: true
              }
            }
      }
    });

    res.status(200).json({
      items: items.map(mapExceptionEscalationEvent)
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/handovers/templates", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = handoverTemplateQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    const items = await prisma.shiftHandoverTemplate.findMany({
      where: {
        line: query.line,
        shiftCode: query.shiftCode
      },
      orderBy: [{ shiftCode: "asc" }, { name: "asc" }],
      take: query.limit,
      include: {
        createdBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        updatedBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        }
      }
    });

    res.status(200).json({
      items: items.map(mapShiftHandoverTemplate)
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.post("/mes/handovers/templates", requirePermission("mes:plan"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = handoverTemplateCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    const created = await prisma.$transaction(async (tx) => {
      const template = await tx.shiftHandoverTemplate.create({
        data: {
          line: body.line,
          name: body.name.trim(),
          shiftCode: body.shiftCode,
          durationMinutes: body.durationMinutes,
          summaryTemplate: body.summaryTemplate?.trim() || null,
          entryTemplates: body.entryTemplates ? (body.entryTemplates as Prisma.InputJsonValue) : undefined,
          createdByUserId: auth.user.id,
          updatedByUserId: auth.user.id
        },
        include: {
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          updatedBy: {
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

    res.status(201).json(mapShiftHandoverTemplate(created));
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      next(new AppError(409, "HANDOVER_TEMPLATE_CONFLICT", "Template name already exists for this line"));
      return;
    }

    next(error);
  }
});

mesRouter.patch("/mes/handovers/templates/:templateId", requirePermission("mes:plan"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { templateId } = handoverTemplateParamsSchema.parse(req.params);
    const body = handoverTemplateUpdateBodySchema.parse(req.body);

    const existing = await prisma.shiftHandoverTemplate.findUnique({
      where: {
        id: templateId
      }
    });

    if (!existing) {
      throw new AppError(404, "HANDOVER_TEMPLATE_NOT_FOUND", `Handover template ${templateId} not found`);
    }

    assertLineScope(req, existing.line);

    const updated = await prisma.$transaction(async (tx) => {
      const template = await tx.shiftHandoverTemplate.update({
        where: {
          id: existing.id
        },
        data: {
          name: body.name === undefined ? undefined : body.name.trim(),
          shiftCode: body.shiftCode,
          durationMinutes: body.durationMinutes,
          summaryTemplate:
            body.summaryTemplate === undefined
              ? undefined
              : (body.summaryTemplate?.trim() || null),
          entryTemplates: body.entryTemplates ? (body.entryTemplates as Prisma.InputJsonValue) : undefined,
          updatedByUserId: auth.user.id
        },
        include: {
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          updatedBy: {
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

    res.status(200).json(mapShiftHandoverTemplate(updated));
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      next(new AppError(409, "HANDOVER_TEMPLATE_CONFLICT", "Template name already exists for this line"));
      return;
    }

    next(error);
  }
});

mesRouter.delete("/mes/handovers/templates/:templateId", requirePermission("mes:plan"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { templateId } = handoverTemplateParamsSchema.parse(req.params);

    const existing = await prisma.shiftHandoverTemplate.findUnique({
      where: {
        id: templateId
      }
    });

    if (!existing) {
      throw new AppError(404, "HANDOVER_TEMPLATE_NOT_FOUND", `Handover template ${templateId} not found`);
    }

    assertLineScope(req, existing.line);

    await prisma.$transaction(async (tx) => {
      await tx.shiftHandoverTemplate.delete({
        where: {
          id: existing.id
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "mes.handover_template_deleted",
        entityType: "shift_handover_template",
        entityId: existing.id,
        metadata: {
          line: existing.line,
          name: existing.name
        }
      });
    });

    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

mesRouter.post("/mes/handovers", requirePermission("mes:plan"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = handoverCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    const template = body.templateId
      ? await prisma.shiftHandoverTemplate.findUnique({
        where: {
          id: body.templateId
        }
      })
      : null;
    if (body.templateId && !template) {
      throw new AppError(404, "HANDOVER_TEMPLATE_NOT_FOUND", `Handover template ${body.templateId} not found`);
    }
    if (template && template.line !== body.line) {
      throw new AppError(
        409,
        "HANDOVER_TEMPLATE_LINE_MISMATCH",
        `Handover template ${template.id} is assigned to ${template.line}, not ${body.line}`
      );
    }

    const startedAt = body.startedAt ?? new Date();
    const endedAt =
      body.endedAt ??
      (template ? new Date(startedAt.getTime() + template.durationMinutes * 60_000) : null);
    const shiftCode = body.shiftCode ?? template?.shiftCode;
    if (!shiftCode) {
      throw new AppError(422, "SHIFT_CODE_REQUIRED", "shiftCode is required when no template is provided");
    }
    if (!endedAt) {
      throw new AppError(422, "SHIFT_END_REQUIRED", "endedAt is required when no template is provided");
    }
    assertValidShiftWindow(startedAt, endedAt);

    const prefillEntries = template ? parseHandoverTemplateEntries(template.entryTemplates) : [];
    const summary = body.summary?.trim() || template?.summaryTemplate?.trim() || null;

    const created = await prisma.$transaction(async (tx) => {
      const handover = await tx.shiftHandover.create({
        data: {
          line: body.line,
          shiftCode,
          startedAt,
          endedAt,
          summary,
          sourceTemplateId: template?.id ?? null,
          createdByUserId: auth.user.id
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
            createdByUserId: auth.user.id
          }))
        });
      }

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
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
        include: {
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          signedOffBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          _count: {
            select: {
              entries: true
            }
          }
        }
      });
    });

    res.status(201).json(mapShiftHandover(created));
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/handovers/current", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = handoverCurrentQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    const now = new Date();

    const current = await prisma.shiftHandover.findFirst({
      where: {
        line: query.line,
        startedAt: { lte: now },
        endedAt: { gte: now }
      },
      orderBy: [
        { status: "asc" },
        { startedAt: "desc" }
      ],
      include: {
        createdBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        signedOffBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        entries: {
          orderBy: {
            createdAt: "asc"
          },
          include: {
            createdBy: {
              select: {
                id: true,
                displayName: true,
                email: true
              }
            },
            exception: {
              select: {
                id: true,
                status: true,
                title: true,
                severity: true,
                createdAt: true
              }
            }
          }
        },
        _count: {
          select: {
            entries: true
          }
        }
      }
    });

    if (!current) {
      res.status(200).json({ handover: null });
      return;
    }

    res.status(200).json({ handover: mapShiftHandover(current) });
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/handovers", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = handoverListQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    const items = await prisma.shiftHandover.findMany({
      where: {
        line: query.line,
        status: query.status
      },
      orderBy: {
        startedAt: "desc"
      },
      take: query.limit,
      include: {
        createdBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        signedOffBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        _count: {
          select: {
            entries: true
          }
        }
      }
    });

    res.status(200).json({
      items: items.map(mapShiftHandover)
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/handovers/:handoverId", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const { handoverId } = handoverParamsSchema.parse(req.params);

    const handover = await prisma.shiftHandover.findUnique({
      where: {
        id: handoverId
      },
      include: {
        createdBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        signedOffBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        entries: {
          orderBy: {
            createdAt: "asc"
          },
          include: {
            createdBy: {
              select: {
                id: true,
                displayName: true,
                email: true
              }
            },
            exception: {
              select: {
                id: true,
                status: true,
                title: true,
                severity: true,
                createdAt: true
              }
            }
          }
        },
        _count: {
          select: {
            entries: true
          }
        }
      }
    });

    if (!handover) {
      throw new AppError(404, "HANDOVER_NOT_FOUND", `Handover ${handoverId} not found`);
    }

    assertLineScope(req, handover.line);

    res.status(200).json(mapShiftHandover(handover));
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/handovers/:handoverId/print-summary", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const { handoverId } = handoverParamsSchema.parse(req.params);

    const handover = await prisma.shiftHandover.findUnique({
      where: {
        id: handoverId
      },
      include: {
        createdBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        signedOffBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        entries: {
          orderBy: {
            createdAt: "asc"
          },
          include: {
            createdBy: {
              select: {
                id: true,
                displayName: true,
                email: true
              }
            },
            exception: {
              select: {
                id: true,
                status: true,
                title: true,
                severity: true,
                createdAt: true
              }
            }
          }
        },
        _count: {
          select: {
            entries: true
          }
        }
      }
    });

    if (!handover) {
      throw new AppError(404, "HANDOVER_NOT_FOUND", `Handover ${handoverId} not found`);
    }

    assertLineScope(req, handover.line);

    const now = new Date();
    const unresolvedExceptions = handover.entries
      .filter((entry) => entry.exception && (entry.exception.status === MesExceptionStatus.open || entry.exception.status === MesExceptionStatus.acknowledged))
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

    res.status(200).json({
      handover: mapShiftHandover(handover),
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
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.post("/mes/handovers/:handoverId/entries", requirePermission("mes:plan"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { handoverId } = handoverParamsSchema.parse(req.params);
    const body = handoverEntryCreateBodySchema.parse(req.body);

    const handover = await prisma.shiftHandover.findUnique({
      where: {
        id: handoverId
      }
    });

    if (!handover) {
      throw new AppError(404, "HANDOVER_NOT_FOUND", `Handover ${handoverId} not found`);
    }

    assertLineScope(req, handover.line);

    if (handover.status !== ShiftHandoverStatus.draft) {
      throw new AppError(409, "HANDOVER_LOCKED", "Handover is already signed off");
    }

    if (body.exceptionId) {
      const linked = await prisma.mesException.findUnique({
        where: {
          id: body.exceptionId
        },
        select: {
          line: true
        }
      });

      if (!linked) {
        throw new AppError(404, "MES_EXCEPTION_NOT_FOUND", `MES exception ${body.exceptionId} not found`);
      }

      if (linked.line !== handover.line) {
        throw new AppError(
          409,
          "MES_EXCEPTION_LINE_MISMATCH",
          `MES exception ${body.exceptionId} is assigned to ${linked.line}, not ${handover.line}`
        );
      }
    }

    const created = await prisma.$transaction(async (tx) => {
      const entry = await tx.shiftHandoverEntry.create({
        data: {
          handoverId: handover.id,
          line: handover.line,
          category: body.category.trim().toLowerCase(),
          priority: body.priority,
          title: body.title.trim(),
          details: body.details?.trim() || null,
          exceptionId: body.exceptionId || null,
          carriedForward: body.carriedForward ?? false,
          resolved: body.resolved ?? false,
          createdByUserId: auth.user.id
        },
        include: {
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          exception: {
            select: {
              id: true,
              status: true,
              title: true,
              severity: true,
              createdAt: true
            }
          }
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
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

    res.status(201).json(mapShiftHandoverEntry(created));
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      next(new AppError(409, "HANDOVER_ENTRY_DUPLICATE", "Entry already exists for this handover/exception"));
      return;
    }

    next(error);
  }
});

mesRouter.post("/mes/handovers/:handoverId/signoff", requirePermission("mes:manage"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { handoverId } = handoverParamsSchema.parse(req.params);
    const body = handoverSignoffBodySchema.parse(req.body);

    const existing = await prisma.shiftHandover.findUnique({
      where: {
        id: handoverId
      }
    });

    if (!existing) {
      throw new AppError(404, "HANDOVER_NOT_FOUND", `Handover ${handoverId} not found`);
    }

    assertLineScope(req, existing.line);

    if (existing.status !== ShiftHandoverStatus.draft) {
      throw new AppError(409, "HANDOVER_LOCKED", "Handover is already signed off");
    }

    const signed = await prisma.$transaction(async (tx) => {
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
          createdByUserId: auth.user.id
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
          signedOffByUserId: auth.user.id,
          signedOffAt: new Date(),
          summary: body.summary?.trim() || existing.summary
        },
        include: {
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          signedOffBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          entries: {
            orderBy: {
              createdAt: "asc"
            },
            include: {
              createdBy: {
                select: {
                  id: true,
                  displayName: true,
                  email: true
                }
              },
              exception: {
                select: {
                  id: true,
                  status: true,
                  title: true,
                  severity: true,
                  createdAt: true
                }
              }
            }
          },
          _count: {
            select: {
              entries: true
            }
          }
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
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

    res.status(200).json(mapShiftHandover(signed));
  } catch (error) {
    next(error);
  }
});

mesRouter.post("/mes/changeover-standards", requirePermission("mes:plan"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = changeoverStandardCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    if (body.machineId) {
      await assertMachineMatchesLine(body.machineId, body.line);
    }

    const created = await prisma.$transaction(async (tx) => {
      const standard = await tx.changeoverStandard.create({
        data: {
          line: body.line,
          machineId: body.machineId,
          name: body.name.trim(),
          description: body.description?.trim(),
          expectedMinutes: body.expectedMinutes,
          steps: body.steps ? (body.steps as Prisma.InputJsonValue) : undefined,
          active: true,
          createdByUserId: auth.user.id
        },
        include: {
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
        action: "mes.changeover_standard_created",
        entityType: "changeover_standard",
        entityId: standard.id,
        metadata: {
          line: standard.line,
          machineId: standard.machineId,
          expectedMinutes: standard.expectedMinutes
        }
      });

      return standard;
    });

    res.status(201).json(mapChangeoverStandard(created));
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/changeover-standards", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = changeoverStandardListQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    if (query.machineId) {
      await assertMachineMatchesLine(query.machineId, query.line);
    }

    const items = await prisma.changeoverStandard.findMany({
      where: {
        line: query.line,
        machineId: query.machineId,
        active: query.active
      },
      orderBy: [{ active: "desc" }, { expectedMinutes: "asc" }, { createdAt: "desc" }],
      take: query.limit,
      include: {
        createdBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        }
      }
    });

    res.status(200).json({
      items: items.map(mapChangeoverStandard)
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.patch("/mes/changeover-standards/:standardId", requirePermission("mes:plan"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { standardId } = changeoverStandardParamsSchema.parse(req.params);
    const body = changeoverStandardUpdateBodySchema.parse(req.body);

    const existing = await prisma.changeoverStandard.findUnique({
      where: { id: standardId },
      include: {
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
      throw new AppError(404, "CHANGEOVER_STANDARD_NOT_FOUND", `Changeover standard ${standardId} not found`);
    }

    assertLineScope(req, existing.line);

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.changeoverStandard.update({
        where: { id: existing.id },
        data: {
          name: body.name === undefined ? undefined : body.name.trim(),
          description:
            body.description === undefined
              ? undefined
              : (body.description?.trim() || null),
          expectedMinutes: body.expectedMinutes,
          steps: body.steps === undefined ? undefined : (body.steps as Prisma.InputJsonValue),
          active: body.active
        },
        include: {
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
        action: "mes.changeover_standard_updated",
        entityType: "changeover_standard",
        entityId: next.id,
        metadata: {
          name: next.name,
          expectedMinutes: next.expectedMinutes,
          active: next.active
        }
      });

      return next;
    });

    res.status(200).json(mapChangeoverStandard(updated));
  } catch (error) {
    next(error);
  }
});

mesRouter.post("/mes/changeover-runs", requirePermission("mes:plan"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = changeoverRunCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    if (body.machineId) {
      await assertMachineMatchesLine(body.machineId, body.line);
    }

    const [workOrder, standard] = await Promise.all([
      body.workOrderId
        ? prisma.workOrder.findUnique({
            where: { id: body.workOrderId },
            select: {
              id: true,
              line: true,
              machineId: true
            }
          })
        : Promise.resolve(null),
      body.standardId
        ? prisma.changeoverStandard.findUnique({
            where: { id: body.standardId },
            select: {
              id: true,
              line: true,
              machineId: true,
              expectedMinutes: true
            }
          })
        : Promise.resolve(null)
    ]);

    if (body.workOrderId && !workOrder) {
      throw new AppError(404, "WORK_ORDER_NOT_FOUND", `Work order ${body.workOrderId} not found`);
    }

    if (workOrder && workOrder.line !== body.line) {
      throw new AppError(409, "WORK_ORDER_LINE_MISMATCH", `Work order ${workOrder.id} is assigned to ${workOrder.line}, not ${body.line}`);
    }

    if (body.standardId && !standard) {
      throw new AppError(404, "CHANGEOVER_STANDARD_NOT_FOUND", `Changeover standard ${body.standardId} not found`);
    }

    if (standard && standard.line !== body.line) {
      throw new AppError(409, "CHANGEOVER_STANDARD_LINE_MISMATCH", `Standard ${standard.id} is assigned to ${standard.line}, not ${body.line}`);
    }

    const expectedMinutes = body.expectedMinutes ?? standard?.expectedMinutes;
    if (!expectedMinutes) {
      throw new AppError(422, "VALIDATION_ERROR", "expectedMinutes is required when no standard is provided");
    }

    const machineId = body.machineId ?? workOrder?.machineId ?? standard?.machineId ?? undefined;
    if (machineId) {
      await assertMachineMatchesLine(machineId, body.line);
    }

    const created = await prisma.$transaction(async (tx) => {
      const run = await tx.changeoverRun.create({
        data: {
          line: body.line,
          machineId,
          workOrderId: body.workOrderId,
          standardId: body.standardId,
          status: ChangeoverRunStatus.planned,
          plannedStartAt: body.plannedStartAt,
          expectedMinutes,
          note: body.note?.trim(),
          createdByUserId: auth.user.id
        },
        include: {
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          closedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          standard: {
            select: {
              id: true,
              name: true,
              expectedMinutes: true
            }
          }
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "mes.changeover_run_planned",
        entityType: "changeover_run",
        entityId: run.id,
        metadata: {
          line: run.line,
          machineId: run.machineId,
          workOrderId: run.workOrderId,
          standardId: run.standardId,
          expectedMinutes: run.expectedMinutes
        }
      });

      return run;
    });

    res.status(201).json(mapChangeoverRun(created));
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/changeover-runs", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = changeoverRunListQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    if (query.machineId) {
      await assertMachineMatchesLine(query.machineId, query.line);
    }

    const items = await prisma.changeoverRun.findMany({
      where: {
        line: query.line,
        status: query.status,
        machineId: query.machineId,
        workOrderId: query.workOrderId
      },
      orderBy: [{ status: "asc" }, { plannedStartAt: "asc" }, { createdAt: "desc" }],
      take: query.limit,
      include: {
        createdBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        closedBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        standard: {
          select: {
            id: true,
            name: true,
            expectedMinutes: true
          }
        }
      }
    });

    const summary = items.reduce(
      (acc, item) => {
        if (item.status === ChangeoverRunStatus.planned) {
          acc.planned += 1;
        } else if (item.status === ChangeoverRunStatus.in_progress) {
          acc.inProgress += 1;
        } else if (item.status === ChangeoverRunStatus.completed) {
          acc.completed += 1;
        } else if (item.status === ChangeoverRunStatus.cancelled) {
          acc.cancelled += 1;
        }

        if (item.setupLossMinutes !== null) {
          acc.totalSetupLossMinutes += item.setupLossMinutes;
          if (item.setupLossMinutes > 0) {
            acc.positiveSetupLossMinutes += item.setupLossMinutes;
          }
        }

        return acc;
      },
      {
        planned: 0,
        inProgress: 0,
        completed: 0,
        cancelled: 0,
        totalSetupLossMinutes: 0,
        positiveSetupLossMinutes: 0
      }
    );

    res.status(200).json({
      summary,
      items: items.map(mapChangeoverRun)
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.patch("/mes/changeover-runs/:runId/start", requirePermission("mes:execute"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { runId } = changeoverRunParamsSchema.parse(req.params);
    const body = changeoverRunStartBodySchema.parse(req.body);

    const existing = await prisma.changeoverRun.findUnique({
      where: { id: runId }
    });

    if (!existing) {
      throw new AppError(404, "CHANGEOVER_RUN_NOT_FOUND", `Changeover run ${runId} not found`);
    }

    assertLineScope(req, existing.line);

    if (!canTransitionStatus(existing.status, ChangeoverRunStatus.in_progress, validChangeoverRunTransitions)) {
      throw new AppError(409, "INVALID_CHANGEOVER_RUN_STATUS_TRANSITION", `Cannot transition ${existing.status} -> in_progress`);
    }

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.changeoverRun.update({
        where: { id: existing.id },
        data: {
          status: ChangeoverRunStatus.in_progress,
          startedAt: existing.startedAt ?? body.startedAt ?? new Date(),
          note: body.note === undefined ? existing.note : (body.note.trim() || null)
        },
        include: {
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          closedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          standard: {
            select: {
              id: true,
              name: true,
              expectedMinutes: true
            }
          }
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "mes.changeover_run_started",
        entityType: "changeover_run",
        entityId: next.id,
        metadata: {
          fromStatus: existing.status,
          toStatus: next.status,
          startedAt: next.startedAt
        }
      });

      return next;
    });

    res.status(200).json(mapChangeoverRun(updated));
  } catch (error) {
    next(error);
  }
});

mesRouter.patch("/mes/changeover-runs/:runId/complete", requirePermission("mes:execute"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { runId } = changeoverRunParamsSchema.parse(req.params);
    const body = changeoverRunCompleteBodySchema.parse(req.body);

    const existing = await prisma.changeoverRun.findUnique({
      where: { id: runId }
    });

    if (!existing) {
      throw new AppError(404, "CHANGEOVER_RUN_NOT_FOUND", `Changeover run ${runId} not found`);
    }

    assertLineScope(req, existing.line);

    if (!canTransitionStatus(existing.status, ChangeoverRunStatus.completed, validChangeoverRunTransitions)) {
      throw new AppError(409, "INVALID_CHANGEOVER_RUN_STATUS_TRANSITION", `Cannot transition ${existing.status} -> completed`);
    }

    const startedAt = existing.startedAt ?? new Date();
    const endedAt = body.endedAt ?? new Date();
    if (endedAt.getTime() < startedAt.getTime()) {
      throw new AppError(409, "INVALID_CHANGEOVER_TIMESTAMPS", "endedAt cannot be earlier than startedAt");
    }

    const actualMinutes = calculateMinutesBetween(startedAt, endedAt);
    const setupLossMinutes = actualMinutes - existing.expectedMinutes;

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.changeoverRun.update({
        where: { id: existing.id },
        data: {
          status: ChangeoverRunStatus.completed,
          startedAt,
          endedAt,
          actualMinutes,
          setupLossMinutes,
          note: body.note === undefined ? existing.note : (body.note.trim() || null),
          closedByUserId: auth.user.id
        },
        include: {
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          closedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          standard: {
            select: {
              id: true,
              name: true,
              expectedMinutes: true
            }
          }
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "mes.changeover_run_completed",
        entityType: "changeover_run",
        entityId: next.id,
        metadata: {
          fromStatus: existing.status,
          toStatus: next.status,
          expectedMinutes: next.expectedMinutes,
          actualMinutes: next.actualMinutes,
          setupLossMinutes: next.setupLossMinutes
        }
      });

      return next;
    });

    res.status(200).json(mapChangeoverRun(updated));
  } catch (error) {
    next(error);
  }
});

mesRouter.post("/mes/maintenance-windows", requirePermission("mes:plan"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = maintenanceWindowCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    if (body.machineId) {
      await assertMachineMatchesLine(body.machineId, body.line);
    }

    if (body.endsAt.getTime() <= body.startsAt.getTime()) {
      throw new AppError(422, "INVALID_MAINTENANCE_WINDOW", "endsAt must be greater than startsAt");
    }

    const created = await prisma.$transaction(async (tx) => {
      const window = await tx.maintenanceWindow.create({
        data: {
          line: body.line,
          machineId: body.machineId,
          title: body.title.trim(),
          reason: body.reason?.trim() || null,
          startsAt: body.startsAt,
          endsAt: body.endsAt,
          createdByUserId: auth.user.id
        },
        include: {
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          closedBy: {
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
        action: "mes.maintenance_window_created",
        entityType: "maintenance_window",
        entityId: window.id,
        metadata: {
          line: window.line,
          machineId: window.machineId,
          startsAt: window.startsAt,
          endsAt: window.endsAt
        }
      });

      return window;
    });

    res.status(201).json(mapMaintenanceWindow(created));
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/maintenance-windows", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = maintenanceWindowListQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    if (query.machineId) {
      await assertMachineMatchesLine(query.machineId, query.line);
    }

    const items = await prisma.maintenanceWindow.findMany({
      where: {
        line: query.line,
        machineId: query.machineId,
        status: query.status,
        endsAt: query.includePast ? undefined : { gte: new Date() }
      },
      orderBy: [{ status: "asc" }, { startsAt: "asc" }, { createdAt: "desc" }],
      take: query.limit,
      include: {
        createdBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        closedBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        }
      }
    });

    res.status(200).json({
      items: items.map(mapMaintenanceWindow)
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.patch("/mes/maintenance-windows/:windowId/status", requirePermission("mes:plan"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { windowId } = maintenanceWindowParamsSchema.parse(req.params);
    const body = maintenanceWindowStatusBodySchema.parse(req.body);

    const existing = await prisma.maintenanceWindow.findUnique({
      where: { id: windowId }
    });

    if (!existing) {
      throw new AppError(404, "MAINTENANCE_WINDOW_NOT_FOUND", `Maintenance window ${windowId} not found`);
    }

    assertLineScope(req, existing.line);

    if (!canTransitionStatus(existing.status, body.status, validMaintenanceWindowTransitions)) {
      throw new AppError(
        409,
        "INVALID_MAINTENANCE_WINDOW_STATUS_TRANSITION",
        `Cannot transition ${existing.status} -> ${body.status}`
      );
    }

    const shouldClose = body.status === MaintenanceWindowStatus.completed || body.status === MaintenanceWindowStatus.cancelled;
    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.maintenanceWindow.update({
        where: { id: existing.id },
        data: {
          status: body.status,
          closedAt: shouldClose ? new Date() : existing.closedAt,
          closedByUserId: shouldClose ? auth.user.id : existing.closedByUserId,
          closureNote:
            body.closureNote === undefined ? existing.closureNote : (body.closureNote.trim() || null)
        },
        include: {
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          closedBy: {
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
        action: "mes.maintenance_window_status_updated",
        entityType: "maintenance_window",
        entityId: next.id,
        metadata: {
          fromStatus: existing.status,
          toStatus: next.status,
          closureNote: next.closureNote
        }
      });

      return next;
    });

    res.status(200).json(mapMaintenanceWindow(updated));
  } catch (error) {
    next(error);
  }
});

mesRouter.post("/mes/pm-tasks", requirePermission("mes:manage"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = pmTaskCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    if (body.machineId) {
      await assertMachineMatchesLine(body.machineId, body.line);
    }

    const created = await prisma.$transaction(async (tx) => {
      const task = await tx.pmTask.create({
        data: {
          line: body.line,
          machineId: body.machineId,
          title: body.title.trim(),
          description: body.description?.trim() || null,
          dueAt: body.dueAt,
          status: PmTaskStatus.open,
          lockPlanning: body.lockPlanning,
          createdByUserId: auth.user.id
        },
        include: {
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          resolvedBy: {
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
        action: "mes.pm_task_created",
        entityType: "pm_task",
        entityId: task.id,
        metadata: {
          line: task.line,
          machineId: task.machineId,
          dueAt: task.dueAt,
          lockPlanning: task.lockPlanning
        }
      });

      return task;
    });

    res.status(201).json(mapPmTask(created));
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/pm-tasks", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = pmTaskListQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    if (query.machineId) {
      await assertMachineMatchesLine(query.machineId, query.line);
    }

    const items = await prisma.pmTask.findMany({
      where: {
        line: query.line,
        machineId: query.machineId,
        status: query.status,
        lockPlanning: query.lockPlanning
      },
      orderBy: [{ status: "asc" }, { dueAt: "asc" }, { createdAt: "desc" }],
      take: query.limit,
      include: {
        createdBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        resolvedBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        }
      }
    });

    res.status(200).json({
      items: items.map(mapPmTask)
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.patch("/mes/pm-tasks/:taskId/status", requirePermission("mes:manage"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { taskId } = pmTaskParamsSchema.parse(req.params);
    const body = pmTaskStatusBodySchema.parse(req.body);

    const existing = await prisma.pmTask.findUnique({
      where: { id: taskId }
    });

    if (!existing) {
      throw new AppError(404, "PM_TASK_NOT_FOUND", `PM task ${taskId} not found`);
    }

    assertLineScope(req, existing.line);

    if (!canTransitionStatus(existing.status, body.status, validPmTaskTransitions)) {
      throw new AppError(
        409,
        "INVALID_PM_TASK_STATUS_TRANSITION",
        `Cannot transition ${existing.status} -> ${body.status}`
      );
    }

    const resolving = body.status === PmTaskStatus.resolved || body.status === PmTaskStatus.cancelled;
    if (resolving && existing.status !== body.status && !body.resolutionNote?.trim()) {
      throw new AppError(422, "PM_RESOLUTION_NOTE_REQUIRED", "resolutionNote is required when resolving or cancelling PM tasks");
    }

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.pmTask.update({
        where: { id: existing.id },
        data: {
          status: body.status,
          lockPlanning: body.lockPlanning === undefined ? undefined : body.lockPlanning,
          resolvedAt: resolving ? new Date() : existing.resolvedAt,
          resolvedByUserId: resolving ? auth.user.id : existing.resolvedByUserId,
          resolutionNote:
            body.resolutionNote === undefined
              ? existing.resolutionNote
              : (body.resolutionNote.trim() || null)
        },
        include: {
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          resolvedBy: {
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
        action: "mes.pm_task_status_updated",
        entityType: "pm_task",
        entityId: next.id,
        metadata: {
          fromStatus: existing.status,
          toStatus: next.status,
          lockPlanning: next.lockPlanning,
          resolutionNote: next.resolutionNote
        }
      });

      return next;
    });

    res.status(200).json(mapPmTask(updated));
  } catch (error) {
    next(error);
  }
});

mesRouter.post("/mes/material-lots", requirePermission("mes:manage"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = materialLotCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    const created = await prisma.$transaction(async (tx) => {
      const lot = await tx.materialLot.create({
        data: {
          line: body.line,
          lotCode: body.lotCode.trim(),
          partNumber: body.partNumber.trim(),
          supplier: body.supplier?.trim(),
          quantityReceived: body.quantityReceived,
          quantityRemaining: body.quantityReceived,
          receivedByUserId: auth.user.id
        },
        include: {
          receivedBy: {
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
        action: "mes.material_lot_received",
        entityType: "material_lot",
        entityId: lot.id,
        metadata: {
          line: lot.line,
          lotCode: lot.lotCode,
          partNumber: lot.partNumber,
          quantityReceived: lot.quantityReceived
        }
      });

      return lot;
    });

    res.status(201).json({
      lotId: created.id,
      line: created.line,
      lotCode: created.lotCode,
      partNumber: created.partNumber,
      supplier: created.supplier,
      quantityReceived: created.quantityReceived,
      quantityRemaining: created.quantityRemaining,
      receivedAt: created.receivedAt,
      createdAt: created.createdAt,
      receivedBy: created.receivedBy
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/material-lots", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = materialLotListQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    const items = await prisma.materialLot.findMany({
      where: {
        line: query.line,
        partNumber: query.partNumber
      },
      orderBy: { receivedAt: "desc" },
      take: query.limit,
      include: {
        receivedBy: {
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
        lotId: item.id,
        line: item.line,
        lotCode: item.lotCode,
        partNumber: item.partNumber,
        supplier: item.supplier,
        quantityReceived: item.quantityReceived,
        quantityRemaining: item.quantityRemaining,
        receivedAt: item.receivedAt,
        createdAt: item.createdAt,
        receivedBy: item.receivedBy
      }))
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.post("/mes/work-orders/:workOrderId/lot-consumptions", requirePermission("mes:execute"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { workOrderId } = workOrderParamsSchema.parse(req.params);
    const body = lotConsumptionBodySchema.parse(req.body);

    const [workOrder, lot] = await Promise.all([
      prisma.workOrder.findUnique({
        where: { id: workOrderId },
        select: {
          id: true,
          line: true
        }
      }),
      prisma.materialLot.findUnique({
        where: { id: body.lotId },
        select: {
          id: true,
          line: true,
          quantityRemaining: true
        }
      })
    ]);

    if (!workOrder) {
      throw new AppError(404, "WORK_ORDER_NOT_FOUND", `Work order ${workOrderId} not found`);
    }
    if (!lot) {
      throw new AppError(404, "LOT_NOT_FOUND", `Material lot ${body.lotId} not found`);
    }

    assertLineScope(req, workOrder.line);

    if (lot.line !== workOrder.line) {
      throw new AppError(409, "LOT_LINE_MISMATCH", `Lot ${lot.id} is assigned to ${lot.line}, not ${workOrder.line}`);
    }

    if (lot.quantityRemaining < body.quantity) {
      throw new AppError(409, "LOT_INSUFFICIENT_QUANTITY", `Lot ${lot.id} has only ${lot.quantityRemaining} remaining`);
    }

    const consumed = await prisma.$transaction(async (tx) => {
      const consumption = await tx.lotConsumption.create({
        data: {
          lotId: lot.id,
          workOrderId: workOrder.id,
          quantity: body.quantity,
          actorUserId: auth.user.id,
          consumedAt: body.consumedAt ?? new Date()
        },
        include: {
          lot: {
            select: {
              id: true,
              lotCode: true,
              partNumber: true
            }
          },
          actor: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          }
        }
      });

      await tx.materialLot.update({
        where: { id: lot.id },
        data: {
          quantityRemaining: {
            decrement: body.quantity
          }
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "mes.material_lot_consumed",
        entityType: "work_order",
        entityId: workOrder.id,
        metadata: {
          lotId: lot.id,
          quantity: body.quantity
        }
      });

      return consumption;
    });

    res.status(201).json({
      consumptionId: consumed.id,
      workOrderId: consumed.workOrderId,
      quantity: consumed.quantity,
      consumedAt: consumed.consumedAt,
      lot: consumed.lot,
      actor: consumed.actor
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/work-orders/:workOrderId/genealogy", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const { workOrderId } = workOrderParamsSchema.parse(req.params);

    const workOrder = await prisma.workOrder.findUnique({
      where: { id: workOrderId },
      select: {
        id: true,
        line: true,
        orderCode: true,
        partNumber: true
      }
    });

    if (!workOrder) {
      throw new AppError(404, "WORK_ORDER_NOT_FOUND", `Work order ${workOrderId} not found`);
    }

    assertLineScope(req, workOrder.line);

    const [consumptions, nonconformances] = await Promise.all([
      prisma.lotConsumption.findMany({
        where: {
          workOrderId: workOrder.id
        },
        orderBy: {
          consumedAt: "asc"
        },
        include: {
          lot: {
            select: {
              id: true,
              lotCode: true,
              partNumber: true,
              supplier: true
            }
          },
          actor: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          }
        }
      }),
      prisma.nonconformance.findMany({
        where: {
          OR: [
            { workOrderId: workOrder.id },
            {
              lotId: {
                in: (
                  await prisma.lotConsumption.findMany({
                    where: { workOrderId: workOrder.id },
                    select: { lotId: true }
                  })
                ).map((item) => item.lotId)
              }
            }
          ]
        },
        orderBy: {
          createdAt: "desc"
        },
        include: {
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          }
        }
      })
    ]);

    res.status(200).json({
      workOrder: {
        workOrderId: workOrder.id,
        line: workOrder.line,
        orderCode: workOrder.orderCode,
        partNumber: workOrder.partNumber
      },
      lots: consumptions.map((item) => ({
        consumptionId: item.id,
        quantity: item.quantity,
        consumedAt: item.consumedAt,
        lot: item.lot,
        actor: item.actor
      })),
      nonconformances: nonconformances.map((item) => ({
        nonconformanceId: item.id,
        status: item.status,
        category: item.category,
        severity: item.severity,
        description: item.description,
        lotId: item.lotId,
        createdAt: item.createdAt,
        createdBy: item.createdBy
      }))
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/dispatch/board", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = dispatchBoardQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    const items = await prisma.workOrder.findMany({
      where: {
        line: query.line,
        status: query.includeCompleted ? undefined : { notIn: [WorkOrderStatus.completed, WorkOrderStatus.cancelled] }
      },
      orderBy: [
        { status: "asc" },
        { priority: "desc" },
        { dueAt: "asc" },
        { scheduledStartAt: "asc" },
        { createdAt: "desc" }
      ],
      take: query.limit,
      include: {
        machine: {
          select: {
            id: true,
            name: true,
            line: true
          }
        },
        createdBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        startedBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        completedBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        operations: {
          orderBy: { sequence: "asc" },
          include: {
            assignedUser: {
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

    const conflictMap = buildScheduleConflictMap(items);
    const now = new Date();
    const [openExceptions, maintenanceWindows, pmLockoutTasks] = await Promise.all([
      prisma.mesException.count({
        where: {
          line: query.line,
          status: {
            in: [MesExceptionStatus.open, MesExceptionStatus.acknowledged]
          }
        }
      }),
      prisma.maintenanceWindow.findMany({
        where: {
          line: query.line,
          status: MaintenanceWindowStatus.scheduled,
          endsAt: {
            gt: now
          }
        },
        select: {
          id: true,
          machineId: true,
          startsAt: true,
          endsAt: true
        }
      }),
      prisma.pmTask.findMany({
        where: {
          line: query.line,
          lockPlanning: true,
          status: {
            in: [PmTaskStatus.open, PmTaskStatus.in_progress]
          }
        },
        select: {
          id: true,
          machineId: true
        }
      })
    ]);
    const maintenanceMap = buildMaintenanceOverlapMap(items, maintenanceWindows);
    const pmLockoutMap = buildPmLockoutMap(items, pmLockoutTasks);

    const summary = items.reduce(
      (acc, item) => {
        if (item.status === WorkOrderStatus.planned) {
          acc.planned += 1;
        } else if (item.status === WorkOrderStatus.in_progress) {
          acc.inProgress += 1;
        } else if (item.status === WorkOrderStatus.completed) {
          acc.completed += 1;
        } else if (item.status === WorkOrderStatus.cancelled) {
          acc.cancelled += 1;
        }
        if (isLatePlannedWorkOrder(item)) {
          acc.latePlanned += 1;
        }
        const maintenanceWindowIds = maintenanceMap.get(item.id) ?? [];
        const pmLockoutTaskIds = pmLockoutMap.get(item.id) ?? [];
        if (maintenanceWindowIds.length > 0 || pmLockoutTaskIds.length > 0) {
          acc.planningBlocked += 1;
        }
        acc.totalTarget += item.targetQuantity;
        acc.totalProduced += item.producedQuantity;
        return acc;
      },
      {
        planned: 0,
        inProgress: 0,
        completed: 0,
        cancelled: 0,
        latePlanned: 0,
        conflicted: conflictMap.size,
        openExceptions,
        maintenanceWindows: maintenanceWindows.length,
        pmLockouts: pmLockoutTasks.length,
        planningBlocked: 0,
        totalTarget: 0,
        totalProduced: 0
      }
    );

    res.status(200).json({
      line: query.line,
      summary,
      items: items.map((item) => ({
        ...mapWorkOrder(item),
        isLate: isLatePlannedWorkOrder(item),
        conflictWorkOrderIds: conflictMap.get(item.id) ?? [],
        maintenanceWindowIds: maintenanceMap.get(item.id) ?? [],
        pmLockoutTaskIds: pmLockoutMap.get(item.id) ?? [],
        isPlanningLocked:
          (maintenanceMap.get(item.id)?.length ?? 0) > 0 ||
          (pmLockoutMap.get(item.id)?.length ?? 0) > 0
      }))
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/planner/templates", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = plannerTemplateQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    const items = await prisma.mesPlannerTemplate.findMany({
      where: {
        line: query.line
      },
      orderBy: [{ name: "asc" }],
      take: query.limit,
      include: {
        createdBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        updatedBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        }
      }
    });

    res.status(200).json({
      items: items.map(mapMesPlannerTemplate)
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.post("/mes/planner/templates", requirePermission("mes:plan"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = plannerTemplateCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    const created = await prisma.$transaction(async (tx) => {
      const template = await tx.mesPlannerTemplate.create({
        data: {
          line: body.line,
          name: body.name.trim(),
          description: body.description?.trim() || null,
          scheduleDefaults: body.scheduleDefaults as Prisma.InputJsonValue,
          createdByUserId: auth.user.id,
          updatedByUserId: auth.user.id
        },
        include: {
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          updatedBy: {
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
        action: "mes.planner_template_created",
        entityType: "mes_planner_template",
        entityId: template.id,
        metadata: {
          line: template.line,
          name: template.name
        }
      });

      return template;
    });

    res.status(201).json(mapMesPlannerTemplate(created));
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      next(new AppError(409, "PLANNER_TEMPLATE_CONFLICT", "Template name already exists for this line"));
      return;
    }

    next(error);
  }
});

mesRouter.patch("/mes/planner/templates/:templateId", requirePermission("mes:plan"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { templateId } = plannerTemplateParamsSchema.parse(req.params);
    const body = plannerTemplateUpdateBodySchema.parse(req.body);

    const existing = await prisma.mesPlannerTemplate.findUnique({
      where: {
        id: templateId
      }
    });

    if (!existing) {
      throw new AppError(404, "PLANNER_TEMPLATE_NOT_FOUND", `Planner template ${templateId} not found`);
    }

    assertLineScope(req, existing.line);

    const updated = await prisma.$transaction(async (tx) => {
      const template = await tx.mesPlannerTemplate.update({
        where: {
          id: existing.id
        },
        data: {
          name: body.name === undefined ? undefined : body.name.trim(),
          description:
            body.description === undefined
              ? undefined
              : (body.description?.trim() || null),
          scheduleDefaults:
            body.scheduleDefaults === undefined
              ? undefined
              : (body.scheduleDefaults as Prisma.InputJsonValue),
          updatedByUserId: auth.user.id
        },
        include: {
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          updatedBy: {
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
        action: "mes.planner_template_updated",
        entityType: "mes_planner_template",
        entityId: template.id,
        metadata: {
          line: template.line,
          name: template.name
        }
      });

      return template;
    });

    res.status(200).json(mapMesPlannerTemplate(updated));
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      next(new AppError(409, "PLANNER_TEMPLATE_CONFLICT", "Template name already exists for this line"));
      return;
    }

    next(error);
  }
});

mesRouter.delete("/mes/planner/templates/:templateId", requirePermission("mes:plan"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { templateId } = plannerTemplateParamsSchema.parse(req.params);

    const existing = await prisma.mesPlannerTemplate.findUnique({
      where: {
        id: templateId
      }
    });

    if (!existing) {
      throw new AppError(404, "PLANNER_TEMPLATE_NOT_FOUND", `Planner template ${templateId} not found`);
    }

    assertLineScope(req, existing.line);

    await prisma.$transaction(async (tx) => {
      await tx.mesPlannerTemplate.delete({
        where: {
          id: existing.id
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "mes.planner_template_deleted",
        entityType: "mes_planner_template",
        entityId: existing.id,
        metadata: {
          line: existing.line,
          name: existing.name
        }
      });
    });

    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

mesRouter.patch("/mes/dispatch/work-orders/:workOrderId/schedule", requirePermission("mes:plan"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { workOrderId } = workOrderParamsSchema.parse(req.params);
    const body = dispatchScheduleBodySchema.parse(req.body);

    const existing = await prisma.workOrder.findUnique({
      where: { id: workOrderId },
      include: {
        machine: {
          select: {
            id: true,
            name: true,
            line: true
          }
        },
        createdBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        startedBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        completedBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        operations: {
          orderBy: { sequence: "asc" },
          include: {
            assignedUser: {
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

    if (!existing) {
      throw new AppError(404, "WORK_ORDER_NOT_FOUND", `Work order ${workOrderId} not found`);
    }

    assertLineScope(req, existing.line);

    const machineId = body.machineId === undefined ? undefined : body.machineId;
    const nextMachineId = body.machineId === undefined ? existing.machineId : body.machineId;
    if (nextMachineId) {
      await assertMachineMatchesLine(nextMachineId, existing.line);
    }

    const nextScheduledStartAt =
      body.scheduledStartAt === undefined ? existing.scheduledStartAt : body.scheduledStartAt;
    const nextPlannedDurationMinutes =
      body.plannedDurationMinutes === undefined
        ? existing.plannedDurationMinutes
        : body.plannedDurationMinutes;
    const nextScheduledEndAt = deriveScheduledEndAt(nextScheduledStartAt, nextPlannedDurationMinutes);

    await assertPlanningLockouts({
      line: existing.line,
      machineId: nextMachineId ?? null,
      scheduledStartAt: nextScheduledStartAt,
      scheduledEndAt: nextScheduledEndAt
    });

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.workOrder.update({
        where: { id: existing.id },
        data: {
          machineId,
          priority: body.priority === undefined ? undefined : body.priority,
          plannedDurationMinutes:
            body.plannedDurationMinutes === undefined ? undefined : body.plannedDurationMinutes,
          scheduledStartAt: body.scheduledStartAt === undefined ? undefined : body.scheduledStartAt,
          scheduledEndAt: nextScheduledEndAt,
          dueAt: body.dueAt === undefined ? undefined : body.dueAt,
          schedulerNote:
            body.schedulerNote === undefined
              ? undefined
              : (body.schedulerNote?.trim() || null)
        },
        include: {
          machine: {
            select: {
              id: true,
              name: true,
              line: true
            }
          },
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          startedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          completedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          operations: {
            orderBy: { sequence: "asc" },
            include: {
              assignedUser: {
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

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "mes.dispatch_schedule_updated",
        entityType: "work_order",
        entityId: next.id,
        metadata: {
          machineId: next.machineId,
          priority: next.priority,
          plannedDurationMinutes: next.plannedDurationMinutes,
          scheduledStartAt: next.scheduledStartAt,
          scheduledEndAt: next.scheduledEndAt,
          dueAt: next.dueAt
        }
      });

      return next;
    });

    res.status(200).json(mapWorkOrder(updated));
  } catch (error) {
    next(error);
  }
});

mesRouter.post("/mes/dispatch/work-orders/bulk-schedule", requirePermission("mes:plan"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = dispatchBulkScheduleBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    const uniqueWorkOrderIds = Array.from(new Set(body.items.map((item) => item.workOrderId)));
    const existingOrders = await prisma.workOrder.findMany({
      where: {
        id: {
          in: uniqueWorkOrderIds
        }
      },
      include: {
        machine: {
          select: {
            id: true,
            name: true,
            line: true
          }
        },
        createdBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        startedBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        completedBy: {
          select: {
            id: true,
            displayName: true,
            email: true
          }
        },
        operations: {
          orderBy: {
            sequence: "asc"
          },
          include: {
            assignedUser: {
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
    const existingById = new Map(existingOrders.map((order) => [order.id, order]));

    const results: Array<{
      workOrderId: string;
      success: boolean;
      dryRun: boolean;
      error?: { code: string; message: string };
      workOrder?: ReturnType<typeof mapWorkOrder>;
    }> = [];

    for (const item of body.items) {
      const existing = existingById.get(item.workOrderId);
      if (!existing) {
        results.push({
          workOrderId: item.workOrderId,
          success: false,
          dryRun: body.dryRun,
          error: {
            code: "WORK_ORDER_NOT_FOUND",
            message: `Work order ${item.workOrderId} not found`
          }
        });
        continue;
      }

      if (existing.line !== body.line) {
        results.push({
          workOrderId: item.workOrderId,
          success: false,
          dryRun: body.dryRun,
          error: {
            code: "WORK_ORDER_LINE_MISMATCH",
            message: `Work order ${existing.id} is assigned to ${existing.line}, not ${body.line}`
          }
        });
        continue;
      }

      try {
        const nextMachineId = item.machineId === undefined ? existing.machineId : item.machineId;
        if (nextMachineId) {
          await assertMachineMatchesLine(nextMachineId, existing.line);
        }

        const nextScheduledStartAt =
          item.scheduledStartAt === undefined ? existing.scheduledStartAt : item.scheduledStartAt;
        const nextPlannedDurationMinutes =
          item.plannedDurationMinutes === undefined
            ? existing.plannedDurationMinutes
            : item.plannedDurationMinutes;
        const nextPriority = item.priority === undefined ? existing.priority : item.priority;
        const nextDueAt = item.dueAt === undefined ? existing.dueAt : item.dueAt;
        const nextSchedulerNote =
          item.schedulerNote === undefined
            ? existing.schedulerNote
            : (item.schedulerNote?.trim() || null);
        const nextScheduledEndAt = deriveScheduledEndAt(nextScheduledStartAt, nextPlannedDurationMinutes);

        await assertPlanningLockouts({
          line: existing.line,
          machineId: nextMachineId ?? null,
          scheduledStartAt: nextScheduledStartAt,
          scheduledEndAt: nextScheduledEndAt
        });

        if (body.dryRun) {
          const preview = {
            ...existing,
            machineId: nextMachineId ?? null,
            priority: nextPriority,
            plannedDurationMinutes: nextPlannedDurationMinutes,
            scheduledStartAt: nextScheduledStartAt,
            scheduledEndAt: nextScheduledEndAt,
            dueAt: nextDueAt,
            schedulerNote: nextSchedulerNote
          };
          results.push({
            workOrderId: existing.id,
            success: true,
            dryRun: true,
            workOrder: mapWorkOrder(preview)
          });
          continue;
        }

        const updated = await prisma.$transaction(async (tx) => {
          const next = await tx.workOrder.update({
            where: {
              id: existing.id
            },
            data: {
              machineId: item.machineId === undefined ? undefined : item.machineId,
              priority: item.priority === undefined ? undefined : item.priority,
              plannedDurationMinutes:
                item.plannedDurationMinutes === undefined ? undefined : item.plannedDurationMinutes,
              scheduledStartAt:
                item.scheduledStartAt === undefined ? undefined : item.scheduledStartAt,
              scheduledEndAt: nextScheduledEndAt,
              dueAt: item.dueAt === undefined ? undefined : item.dueAt,
              schedulerNote:
                item.schedulerNote === undefined
                  ? undefined
                  : (item.schedulerNote?.trim() || null)
            },
            include: {
              machine: {
                select: {
                  id: true,
                  name: true,
                  line: true
                }
              },
              createdBy: {
                select: {
                  id: true,
                  displayName: true,
                  email: true
                }
              },
              startedBy: {
                select: {
                  id: true,
                  displayName: true,
                  email: true
                }
              },
              completedBy: {
                select: {
                  id: true,
                  displayName: true,
                  email: true
                }
              },
              operations: {
                orderBy: {
                  sequence: "asc"
                },
                include: {
                  assignedUser: {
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

          await createAuditEvent(tx, {
            actorUserId: auth.user.id,
            action: "mes.dispatch_schedule_updated",
            entityType: "work_order",
            entityId: next.id,
            metadata: {
              bulk: true,
              machineId: next.machineId,
              priority: next.priority,
              plannedDurationMinutes: next.plannedDurationMinutes,
              scheduledStartAt: next.scheduledStartAt,
              scheduledEndAt: next.scheduledEndAt,
              dueAt: next.dueAt
            }
          });

          return next;
        });

        results.push({
          workOrderId: existing.id,
          success: true,
          dryRun: false,
          workOrder: mapWorkOrder(updated)
        });
      } catch (error) {
        if (error instanceof AppError) {
          results.push({
            workOrderId: item.workOrderId,
            success: false,
            dryRun: body.dryRun,
            error: {
              code: error.code,
              message: error.message
            }
          });
          continue;
        }

        results.push({
          workOrderId: item.workOrderId,
          success: false,
          dryRun: body.dryRun,
          error: {
            code: "BULK_SCHEDULE_FAILED",
            message: "Unexpected error while applying bulk schedule"
          }
        });
      }
    }

    const successCount = results.filter((item) => item.success).length;
    res.status(200).json({
      line: body.line,
      dryRun: body.dryRun,
      summary: {
        total: results.length,
        success: successCount,
        failed: results.length - successCount
      },
      results
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/preferences", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const query = mesPreferenceQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    const preference = await prisma.userPreference.findUnique({
      where: {
        userId_line_namespace: {
          userId: auth.user.id,
          line: query.line,
          namespace: query.namespace
        }
      }
    });

    res.status(200).json({
      line: query.line,
      namespace: query.namespace,
      preference: preference ? mapUserPreference(preference) : null,
      payload: preference?.payload ?? null
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.put("/mes/preferences", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = mesPreferenceUpsertBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    const normalizedPayload = normalizePreferencePayload(body.namespace, body.payload);

    const updated = await prisma.$transaction(async (tx) => {
      const preference = await tx.userPreference.upsert({
        where: {
          userId_line_namespace: {
            userId: auth.user.id,
            line: body.line,
            namespace: body.namespace
          }
        },
        create: {
          userId: auth.user.id,
          line: body.line,
          namespace: body.namespace,
          payload: normalizedPayload as Prisma.InputJsonValue
        },
        update: {
          payload: normalizedPayload as Prisma.InputJsonValue
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "mes.preference_upserted",
        entityType: "user_preference",
        entityId: preference.id,
        metadata: {
          line: preference.line,
          namespace: preference.namespace
        }
      });

      return preference;
    });

    res.status(200).json(mapUserPreference(updated));
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/my-work", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const query = mesMyWorkQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    const now = new Date();
    const dueWindowEnd = new Date(now.getTime() + query.dueWindowDays * 24 * 60 * 60 * 1000);
    const canManage = hasPermission(auth, "mes:manage");

    const exceptionFilters: Prisma.MesExceptionWhereInput[] = [
      {
        line: query.line
      },
      {
        status: {
          in: [MesExceptionStatus.open, MesExceptionStatus.acknowledged]
        }
      }
    ];
    if (!canManage) {
      exceptionFilters.push({
        OR: [
          { ownerUserId: auth.user.id },
          { raisedByUserId: auth.user.id }
        ]
      });
    }

    const [exceptions, assignments, operations, handovers] = await Promise.all([
      prisma.mesException.findMany({
        where: {
          AND: exceptionFilters
        },
        orderBy: [{ ackDueAt: "asc" }, { createdAt: "desc" }],
        take: 25,
        include: {
          raisedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          owner: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          acknowledgedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          resolvedBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          }
        }
      }),
      prisma.skillAssignment.findMany({
        where: {
          line: query.line,
          assigneeUserId: auth.user.id,
          status: {
            in: ["assigned", "in_progress"]
          },
          dueAt: {
            lte: dueWindowEnd
          }
        },
        orderBy: [{ dueAt: "asc" }, { createdAt: "desc" }],
        take: 25,
        include: {
          skill: {
            select: {
              id: true,
              key: true,
              name: true
            }
          }
        }
      }),
      prisma.workOrderOperation.findMany({
        where: {
          assignedUserId: auth.user.id,
          status: {
            in: [WorkOrderOperationStatus.planned, WorkOrderOperationStatus.in_progress]
          },
          workOrder: {
            line: query.line,
            status: {
              in: [WorkOrderStatus.planned, WorkOrderStatus.in_progress]
            }
          }
        },
        orderBy: [{ sequence: "asc" }, { createdAt: "desc" }],
        take: 25,
        include: {
          workOrder: {
            select: {
              id: true,
              orderCode: true,
              partNumber: true,
              status: true,
              scheduledStartAt: true,
              dueAt: true
            }
          }
        }
      }),
      prisma.shiftHandover.findMany({
        where: {
          line: query.line,
          status: ShiftHandoverStatus.draft,
          ...(canManage ? {} : { createdByUserId: auth.user.id })
        },
        orderBy: [{ startedAt: "desc" }],
        take: 15,
        include: {
          createdBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          signedOffBy: {
            select: {
              id: true,
              displayName: true,
              email: true
            }
          },
          _count: {
            select: {
              entries: true
            }
          }
        }
      })
    ]);

    res.status(200).json({
      line: query.line,
      generatedAt: now,
      dueWindowDays: query.dueWindowDays,
      summary: {
        exceptions: exceptions.length,
        retrainingDueSoon: assignments.length,
        assignedOperations: operations.length,
        pendingHandovers: handovers.length
      },
      exceptions: exceptions.map(mapMesException),
      retrainingDueSoon: assignments.map((assignment) => ({
        assignmentId: assignment.id,
        skillId: assignment.skill.id,
        skillKey: assignment.skill.key,
        skillName: assignment.skill.name,
        status: assignment.status,
        dueAt: assignment.dueAt,
        updatedAt: assignment.updatedAt
      })),
      assignedOperations: operations.map((operation) => ({
        operationId: operation.id,
        status: operation.status,
        sequence: operation.sequence,
        code: operation.code,
        name: operation.name,
        workOrder: {
          workOrderId: operation.workOrder.id,
          orderCode: operation.workOrder.orderCode,
          partNumber: operation.workOrder.partNumber,
          status: operation.workOrder.status,
          scheduledStartAt: operation.workOrder.scheduledStartAt,
          dueAt: operation.workOrder.dueAt
        }
      })),
      pendingHandovers: handovers.map(mapShiftHandover)
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.post("/mes/integration-sync", requirePermission("mes:manage"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const body = integrationCreateBodySchema.parse(req.body);
    assertLineScope(req, body.line);

    if (body.workOrderId) {
      const workOrder = await prisma.workOrder.findUnique({
        where: { id: body.workOrderId },
        select: {
          line: true
        }
      });
      if (!workOrder) {
        throw new AppError(404, "WORK_ORDER_NOT_FOUND", `Work order ${body.workOrderId} not found`);
      }
      if (workOrder.line !== body.line) {
        throw new AppError(409, "WORK_ORDER_LINE_MISMATCH", `Work order ${body.workOrderId} is assigned to ${workOrder.line}, not ${body.line}`);
      }
    }

    const created = await prisma.$transaction(async (tx) => {
      const job = await tx.integrationSyncJob.create({
        data: {
          line: body.line,
          system: body.system.trim(),
          direction: body.direction.trim(),
          entityType: body.entityType.trim(),
          entityId: body.entityId.trim(),
          workOrderId: body.workOrderId,
          payload: body.payload as Prisma.InputJsonValue | undefined,
          status: IntegrationSyncStatus.queued,
          triggeredByUserId: auth.user.id
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "mes.integration_sync_queued",
        entityType: "integration_sync_job",
        entityId: job.id,
        metadata: {
          line: job.line,
          system: job.system,
          entityType: job.entityType,
          entityId: job.entityId
        }
      });

      return job;
    });

    res.status(201).json({
      jobId: created.id,
      line: created.line,
      system: created.system,
      direction: created.direction,
      status: created.status,
      entityType: created.entityType,
      entityId: created.entityId,
      workOrderId: created.workOrderId,
      payload: created.payload,
      attemptCount: created.attemptCount,
      nextRetryAt: created.nextRetryAt,
      lastError: created.lastError,
      createdAt: created.createdAt,
      updatedAt: created.updatedAt
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/integration-sync", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = integrationListQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    const items = await prisma.integrationSyncJob.findMany({
      where: {
        line: query.line,
        system: query.system,
        status: query.status
      },
      orderBy: { createdAt: "desc" },
      take: query.limit
    });

    res.status(200).json({
      items: items.map((item) => ({
        jobId: item.id,
        line: item.line,
        system: item.system,
        direction: item.direction,
        status: item.status,
        entityType: item.entityType,
        entityId: item.entityId,
        workOrderId: item.workOrderId,
        payload: item.payload,
        attemptCount: item.attemptCount,
        nextRetryAt: item.nextRetryAt,
        lastError: item.lastError,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt
      }))
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.get("/mes/integration-sync/reconciliation", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = integrationReconciliationQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    const windowStart = new Date(Date.now() - query.windowMinutes * 60_000);

    const [counts, failedJobs] = await Promise.all([
      prisma.integrationSyncJob.groupBy({
        by: ["status"],
        where: {
          line: query.line,
          system: query.system,
          createdAt: {
            gte: windowStart
          }
        },
        _count: {
          _all: true
        }
      }),
      prisma.integrationSyncJob.findMany({
        where: {
          line: query.line,
          system: query.system,
          status: IntegrationSyncStatus.failed,
          createdAt: {
            gte: windowStart
          }
        },
        orderBy: { updatedAt: "desc" },
        take: 25
      })
    ]);

    const summary = {
      queued: 0,
      processing: 0,
      completed: 0,
      failed: 0
    };

    for (const row of counts) {
      summary[row.status] = row._count._all;
    }

    res.status(200).json({
      line: query.line,
      system: query.system ?? null,
      windowMinutes: query.windowMinutes,
      summary,
      failedJobs: failedJobs.map((job) => ({
        jobId: job.id,
        system: job.system,
        direction: job.direction,
        entityType: job.entityType,
        entityId: job.entityId,
        status: job.status,
        attemptCount: job.attemptCount,
        nextRetryAt: job.nextRetryAt,
        lastError: job.lastError,
        updatedAt: job.updatedAt
      }))
    });
  } catch (error) {
    next(error);
  }
});

mesRouter.patch("/mes/integration-sync/:jobId/retry", requirePermission("mes:manage"), async (req, res, next) => {
  try {
    const auth = requireAuthContext(req);
    const { jobId } = integrationJobParamsSchema.parse(req.params);

    const existing = await prisma.integrationSyncJob.findUnique({
      where: { id: jobId }
    });

    if (!existing) {
      throw new AppError(404, "INTEGRATION_SYNC_JOB_NOT_FOUND", `Integration sync job ${jobId} not found`);
    }

    assertLineScope(req, existing.line);

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.integrationSyncJob.update({
        where: { id: existing.id },
        data: {
          status: IntegrationSyncStatus.queued,
          attemptCount: {
            increment: 1
          },
          nextRetryAt: null,
          lastError: null,
          triggeredByUserId: auth.user.id
        }
      });

      await createAuditEvent(tx, {
        actorUserId: auth.user.id,
        action: "mes.integration_sync_retried",
        entityType: "integration_sync_job",
        entityId: next.id,
        metadata: {
          line: next.line,
          system: next.system,
          attemptCount: next.attemptCount
        }
      });

      return next;
    });

    res.status(200).json({
      jobId: updated.id,
      line: updated.line,
      system: updated.system,
      direction: updated.direction,
      status: updated.status,
      entityType: updated.entityType,
      entityId: updated.entityId,
      workOrderId: updated.workOrderId,
      payload: updated.payload,
      attemptCount: updated.attemptCount,
      nextRetryAt: updated.nextRetryAt,
      lastError: updated.lastError,
      createdAt: updated.createdAt,
      updatedAt: updated.updatedAt
    });
  } catch (error) {
    next(error);
  }
});
