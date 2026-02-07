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
import { assertLineScope, hasPermission, requireAuthContext } from "../../auth/permissions.js";
import { verifySecret } from "../../auth/secret.js";
import { decodeCursorToken, encodeCursorToken } from "../../lib/cursor.js";
import { AppError } from "../../lib/errors.js";
import { sha256 } from "../../lib/hash.js";
import { boundedJsonObjectSchema } from "../../lib/json-schema.js";
import { prisma } from "../../lib/prisma.js";
import { requirePermission } from "../../middleware/rbac.js";
import { createAuditEvent } from "../../services/audit-service.js";
import {
  mesExceptionInclude,
  userSummarySelect,
  workOrderBaseInclude
} from "../../services/includes.js";
import { fetchMesKpiSnapshot } from "../../services/mes-kpi-adapter.js";
import {
  DEFAULT_EXCEPTION_ESCALATION_POLICY,
  normalizeEscalationRoles
} from "../../services/mes-exception-escalation-service.js";
import {
  buildMesExceptionListWhere,
  buildMesExceptionOrderBy,
  buildMesExceptionTake
} from "../../services/mes/exception-service.js";
import { buildWorkOrderListWhere } from "../../services/mes/work-order-service.js";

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

export const downtimeCreateBodySchema = z.object({
  line: z.string().min(1),
  machineId: z.string().min(1).optional(),
  workOrderId: z.string().min(1).optional(),
  reasonCode: z.string().min(1).max(80),
  comment: z.string().max(1_000).optional(),
  startedAt: z.coerce.date().optional(),
  endedAt: z.coerce.date().optional()
});

export const downtimeCloseParamsSchema = z.object({
  eventId: z.string().min(1)
});

export const downtimeCloseBodySchema = z.object({
  endedAt: z.coerce.date().optional(),
  comment: z.string().max(1_000).optional()
});

export const oeeQuerySchema = z.object({
  line: z.string().min(1),
  machineId: z.string().min(1).optional(),
  windowMinutes: z.coerce.number().int().min(5).max(1_440).default(60)
});

export const qualityCheckCreateBodySchema = z.object({
  line: z.string().min(1),
  machineId: z.string().min(1).optional(),
  workOrderId: z.string().min(1).optional(),
  checkpoint: z.string().min(1).max(160),
  result: z.nativeEnum(QualityCheckResult),
  measuredValue: z.coerce.number().finite().optional(),
  measuredUnit: z.string().max(40).optional(),
  note: z.string().max(1_000).optional()
});

export const qualityCheckListQuerySchema = z.object({
  line: z.string().min(1),
  machineId: z.string().min(1).optional(),
  workOrderId: z.string().min(1).optional(),
  result: z.nativeEnum(QualityCheckResult).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100)
});

export const nonconformanceCreateBodySchema = z.object({
  line: z.string().min(1),
  machineId: z.string().min(1).optional(),
  workOrderId: z.string().min(1).optional(),
  lotId: z.string().min(1).optional(),
  category: z.string().min(1).max(120),
  severity: z.string().min(1).max(40),
  description: z.string().min(1).max(2_000)
});

export const nonconformanceListQuerySchema = z.object({
  line: z.string().min(1),
  status: z.nativeEnum(NonconformanceStatus).optional(),
  machineId: z.string().min(1).optional(),
  workOrderId: z.string().min(1).optional(),
  lotId: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100)
});

export const nonconformanceParamsSchema = z.object({
  nonconformanceId: z.string().min(1)
});

export const nonconformanceStatusBodySchema = z.object({
  status: z.nativeEnum(NonconformanceStatus),
  disposition: z.string().max(1_000).optional()
});

export const materialLotCreateBodySchema = z.object({
  line: z.string().min(1),
  lotCode: z.string().min(1).max(120),
  partNumber: z.string().min(1).max(120),
  supplier: z.string().max(120).optional(),
  quantityReceived: z.coerce.number().int().positive()
});

export const materialLotListQuerySchema = z.object({
  line: z.string().min(1),
  partNumber: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100)
});

export const lotConsumptionBodySchema = z.object({
  lotId: z.string().min(1),
  quantity: z.coerce.number().int().positive(),
  consumedAt: z.coerce.date().optional()
});

export const dispatchBoardQuerySchema = z.object({
  line: z.string().min(1),
  includeCompleted: queryBooleanSchema.optional().default(false),
  limit: z.coerce.number().int().min(1).max(200).default(100)
});

export const dispatchScheduleBodySchema = z.object({
  machineId: z.string().min(1).nullable().optional(),
  scheduledStartAt: z.coerce.date().nullable().optional(),
  priority: z.coerce.number().int().min(1).max(5).optional(),
  plannedDurationMinutes: z.coerce.number().int().min(5).max(1_440).nullable().optional(),
  dueAt: z.coerce.date().nullable().optional(),
  schedulerNote: z.string().max(500).nullable().optional()
});

export const integrationCreateBodySchema = z.object({
  line: z.string().min(1),
  system: z.string().min(1).max(80),
  direction: z.string().min(1).max(40),
  entityType: z.string().min(1).max(80),
  entityId: z.string().min(1).max(120),
  workOrderId: z.string().min(1).optional(),
  payload: boundedJsonObjectSchema({ fieldName: "payload", maxBytes: 131_072 }).optional()
});

export const integrationListQuerySchema = z.object({
  line: z.string().min(1),
  system: z.string().min(1).optional(),
  status: z.nativeEnum(IntegrationSyncStatus).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100)
});

export const integrationJobParamsSchema = z.object({
  jobId: z.string().min(1)
});

export const integrationReconciliationQuerySchema = z.object({
  line: z.string().min(1),
  system: z.string().min(1).optional(),
  windowMinutes: z.coerce.number().int().min(15).max(10_080).default(1_440)
});

export const mesExceptionCreateBodySchema = z.object({
  line: z.string().min(1),
  machineId: z.string().min(1).optional(),
  workOrderId: z.string().min(1).optional(),
  type: z.string().min(1).max(80),
  severity: z.enum(["low", "medium", "high", "critical"]).default("medium"),
  title: z.string().min(1).max(160),
  description: z.string().max(2_000).optional()
});

export const mesExceptionListQuerySchema = z.object({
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

export const mesExceptionParamsSchema = z.object({
  exceptionId: z.string().min(1)
});

export const mesExceptionAcknowledgeBodySchema = z.object({
  acknowledgementNote: z.string().max(500).optional()
});

export const mesExceptionResolveBodySchema = z.object({
  resolutionNote: z.string().min(1).max(1_000)
});

export const mesExceptionOwnerBodySchema = z.object({
  ownerUserId: z.string().min(1).nullable()
});

export const mesExceptionSnoozeBodySchema = z.object({
  snoozedUntil: z.coerce.date().optional(),
  snoozeReason: z.string().max(500).optional(),
  toNextShift: z.boolean().optional().default(false),
  clear: z.boolean().optional().default(false)
});

export const mesExceptionBulkAcknowledgeBodySchema = z.object({
  line: z.string().min(1),
  exceptionIds: z.array(z.string().min(1)).min(1).max(200),
  acknowledgementNote: z.string().max(500).optional()
});

export const mesExceptionBulkResolveBodySchema = z.object({
  line: z.string().min(1),
  exceptionIds: z.array(z.string().min(1)).min(1).max(200),
  resolutionNote: z.string().min(1).max(1_000)
});

export const exceptionEscalationPolicyQuerySchema = z.object({
  line: z.string().min(1)
});

export const exceptionEscalationPolicyUpsertBodySchema = z.object({
  line: z.string().min(1),
  acknowledgeWithinMinutes: z.coerce.number().int().min(1).max(1_440),
  resolveWithinMinutes: z.coerce.number().int().min(1).max(10_080),
  escalationIntervalMinutes: z.coerce.number().int().min(1).max(1_440),
  escalationRoles: z.array(z.string().trim().min(2).max(40).regex(/^[a-z_]+$/)).min(1).max(8),
  active: z.boolean().default(true)
});

export const exceptionEscalationListQuerySchema = z.object({
  line: z.string().min(1),
  exceptionId: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100)
});

const shiftCodeSchema = z.enum(["A", "B", "C"]);
const handoverPrioritySchema = z.enum(["low", "medium", "high", "critical"]);

export const handoverCreateBodySchema = z.object({
  line: z.string().min(1),
  shiftCode: shiftCodeSchema.optional(),
  startedAt: z.coerce.date().optional(),
  endedAt: z.coerce.date().optional(),
  summary: z.string().max(2_000).optional(),
  templateId: z.string().min(1).optional()
});

export const handoverCurrentQuerySchema = z.object({
  line: z.string().min(1)
});

export const handoverListQuerySchema = z.object({
  line: z.string().min(1),
  status: z.nativeEnum(ShiftHandoverStatus).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50)
});

export const handoverParamsSchema = z.object({
  handoverId: z.string().min(1)
});

export const handoverEntryCreateBodySchema = z.object({
  category: z.string().min(1).max(80),
  priority: handoverPrioritySchema.default("medium"),
  title: z.string().min(1).max(160),
  details: z.string().max(2_000).optional(),
  exceptionId: z.string().min(1).optional(),
  carriedForward: z.boolean().optional().default(false),
  resolved: z.boolean().optional().default(false)
});

export const handoverSignoffBodySchema = z.object({
  summary: z.string().max(2_000).optional()
});

export const handoverTemplateQuerySchema = z.object({
  line: z.string().min(1),
  shiftCode: shiftCodeSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50)
});

export const handoverTemplateParamsSchema = z.object({
  templateId: z.string().min(1)
});

const handoverTemplateEntrySchema = z.object({
  category: z.string().min(1).max(80),
  priority: handoverPrioritySchema.default("medium"),
  title: z.string().min(1).max(160),
  details: z.string().max(2_000).optional()
});

export const handoverTemplateCreateBodySchema = z.object({
  line: z.string().min(1),
  name: z.string().min(1).max(120),
  shiftCode: shiftCodeSchema,
  durationMinutes: z.coerce.number().int().min(60).max(720),
  summaryTemplate: z.string().max(2_000).optional(),
  entryTemplates: z.array(handoverTemplateEntrySchema).max(50).optional()
});

export const handoverTemplateUpdateBodySchema = z.object({
  name: z.string().min(1).max(120).optional(),
  shiftCode: shiftCodeSchema.optional(),
  durationMinutes: z.coerce.number().int().min(60).max(720).optional(),
  summaryTemplate: z.string().max(2_000).nullable().optional(),
  entryTemplates: z.array(handoverTemplateEntrySchema).max(50).optional()
});

export const mesPreferenceQuerySchema = z.object({
  line: z.string().min(1),
  namespace: z.string().min(1).max(120)
});

export const mesPreferenceUpsertBodySchema = z.object({
  line: z.string().min(1),
  namespace: z.string().min(1).max(120),
  payload: boundedJsonObjectSchema({ fieldName: "payload", maxBytes: 32_768 })
});

export const plannerTemplateQuerySchema = z.object({
  line: z.string().min(1),
  limit: z.coerce.number().int().min(1).max(200).default(100)
});

export const plannerTemplateParamsSchema = z.object({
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

export const plannerTemplateCreateBodySchema = z.object({
  line: z.string().min(1),
  name: z.string().min(1).max(120),
  description: z.string().max(1_000).optional(),
  scheduleDefaults: plannerScheduleDefaultsSchema
});

export const plannerTemplateUpdateBodySchema = z.object({
  name: z.string().min(1).max(120).optional(),
  description: z.string().max(1_000).nullable().optional(),
  scheduleDefaults: plannerScheduleDefaultsSchema.optional()
});

export const workOrderListCursorSchema = z.object({
  workOrderId: z.string().min(1)
});

export const mesExceptionCursorSchema = z.object({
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

export const dispatchBulkScheduleBodySchema = z.object({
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

export const mesMyWorkQuerySchema = z.object({
  line: z.string().min(1),
  dueWindowDays: z.coerce.number().int().min(1).max(30).default(7)
});

export const changeoverStandardCreateBodySchema = z.object({
  line: z.string().min(1),
  machineId: z.string().min(1).optional(),
  name: z.string().min(1).max(160),
  description: z.string().max(1_000).optional(),
  expectedMinutes: z.coerce.number().int().min(1).max(480),
  steps: z.array(z.string().min(1).max(240)).max(40).optional()
});

export const changeoverStandardListQuerySchema = z.object({
  line: z.string().min(1),
  machineId: z.string().min(1).optional(),
  active: queryBooleanSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100)
});

export const changeoverStandardParamsSchema = z.object({
  standardId: z.string().min(1)
});

export const changeoverStandardUpdateBodySchema = z.object({
  name: z.string().min(1).max(160).optional(),
  description: z.string().max(1_000).nullable().optional(),
  expectedMinutes: z.coerce.number().int().min(1).max(480).optional(),
  steps: z.array(z.string().min(1).max(240)).max(40).optional(),
  active: z.boolean().optional()
});

export const changeoverRunCreateBodySchema = z.object({
  line: z.string().min(1),
  machineId: z.string().min(1).optional(),
  workOrderId: z.string().min(1).optional(),
  standardId: z.string().min(1).optional(),
  plannedStartAt: z.coerce.date().optional(),
  expectedMinutes: z.coerce.number().int().min(1).max(480).optional(),
  note: z.string().max(1_000).optional()
});

export const changeoverRunListQuerySchema = z.object({
  line: z.string().min(1),
  status: z.nativeEnum(ChangeoverRunStatus).optional(),
  machineId: z.string().min(1).optional(),
  workOrderId: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100)
});

export const changeoverRunParamsSchema = z.object({
  runId: z.string().min(1)
});

export const changeoverRunStartBodySchema = z.object({
  startedAt: z.coerce.date().optional(),
  note: z.string().max(1_000).optional()
});

export const changeoverRunCompleteBodySchema = z.object({
  endedAt: z.coerce.date().optional(),
  note: z.string().max(1_000).optional()
});

export const maintenanceWindowCreateBodySchema = z.object({
  line: z.string().min(1),
  machineId: z.string().min(1).optional(),
  title: z.string().min(1).max(160),
  reason: z.string().max(1_000).optional(),
  startsAt: z.coerce.date(),
  endsAt: z.coerce.date()
});

export const maintenanceWindowListQuerySchema = z.object({
  line: z.string().min(1),
  machineId: z.string().min(1).optional(),
  status: z.nativeEnum(MaintenanceWindowStatus).optional(),
  includePast: queryBooleanSchema.optional().default(false),
  limit: z.coerce.number().int().min(1).max(200).default(100)
});

export const maintenanceWindowParamsSchema = z.object({
  windowId: z.string().min(1)
});

export const maintenanceWindowStatusBodySchema = z.object({
  status: z.nativeEnum(MaintenanceWindowStatus),
  closureNote: z.string().max(500).optional()
});

export const pmTaskCreateBodySchema = z.object({
  line: z.string().min(1),
  machineId: z.string().min(1).optional(),
  title: z.string().min(1).max(160),
  description: z.string().max(2_000).optional(),
  dueAt: z.coerce.date().optional(),
  lockPlanning: z.boolean().optional().default(true)
});

export const pmTaskListQuerySchema = z.object({
  line: z.string().min(1),
  machineId: z.string().min(1).optional(),
  status: z.nativeEnum(PmTaskStatus).optional(),
  lockPlanning: queryBooleanSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100)
});

export const pmTaskParamsSchema = z.object({
  taskId: z.string().min(1)
});

export const pmTaskStatusBodySchema = z.object({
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

export const validNonconformanceTransitions: Record<NonconformanceStatus, NonconformanceStatus[]> = {
  open: ["contained", "resolved", "closed"],
  contained: ["resolved", "closed"],
  resolved: ["closed"],
  closed: []
};

export const validMesExceptionTransitions: Record<MesExceptionStatus, MesExceptionStatus[]> = {
  open: ["acknowledged", "resolved"],
  acknowledged: ["resolved"],
  resolved: []
};

export const validChangeoverRunTransitions: Record<ChangeoverRunStatus, ChangeoverRunStatus[]> = {
  planned: ["in_progress", "cancelled"],
  in_progress: ["completed", "cancelled"],
  completed: [],
  cancelled: []
};

export const validMaintenanceWindowTransitions: Record<MaintenanceWindowStatus, MaintenanceWindowStatus[]> = {
  scheduled: ["completed", "cancelled"],
  completed: [],
  cancelled: []
};

export const validPmTaskTransitions: Record<PmTaskStatus, PmTaskStatus[]> = {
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

export function assertValidShiftWindow(startedAt: Date, endedAt: Date): void {
  if (endedAt <= startedAt) {
    throw new AppError(422, "INVALID_SHIFT_WINDOW", "Shift endedAt must be after startedAt");
  }
}

export function buildDefaultEscalationPolicy(line: string) {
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

export function compareExceptionSeverity(left: string, right: string): number {
  return (exceptionSeverityRank[right] ?? 0) - (exceptionSeverityRank[left] ?? 0);
}

export function parseHandoverTemplateEntries(value: unknown): Array<{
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

export async function resolveSnoozeUntilFromNextShift(line: string, now: Date): Promise<Date> {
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

export function calculateMinutesBetween(startedAt: Date, endedAt: Date): number {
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

export function buildScheduleConflictMap(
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

export function buildMaintenanceOverlapMap(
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

export function buildPmLockoutMap(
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

export function isLatePlannedWorkOrder(order: {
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

export function mapMesException(item: {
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

export function mapExceptionEscalationPolicy(item: {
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

export function mapExceptionEscalationEvent(item: {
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

export function mapShiftHandoverEntry(item: {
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

export function mapShiftHandover(item: {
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

export function mapShiftHandoverTemplate(item: {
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

export function mapMesPlannerTemplate(item: {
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

export function mapUserPreference(item: {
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

export function normalizePreferencePayload(namespace: string, payload: Record<string, unknown>): Record<string, unknown> {
  if (namespace === "mes.exception.saved_filters") {
    return mesSavedFiltersPreferenceSchema.parse(payload);
  }

  if (namespace === "mes.dashboard.layout") {
    return mesDashboardLayoutPreferenceSchema.parse(payload);
  }

  return payload;
}

export function mapChangeoverStandard(item: {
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

export function mapChangeoverRun(item: {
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

export function mapMaintenanceWindow(item: {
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

export function mapPmTask(item: {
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

