export type Permission =
  | "work_instruction:read"
  | "work_instruction:manage"
  | "signature:create"
  | "skill:read"
  | "skill:manage"
  | "skill:update_self"
  | "mes:read"
  | "mes:plan"
  | "mes:execute"
  | "mes:manage"
  | "audit:read";

export interface UserScope {
  scopeType: string;
  scopeValue: string;
}

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  role: string;
  permissions: Permission[];
  scopes: UserScope[];
}

export interface AuthSession {
  tokenType: "Bearer";
  accessToken: string;
  accessTokenExpiresAt: string;
  refreshToken: string;
  refreshTokenExpiresAt: string;
  sessionId: string;
  user: AuthUser;
}

export interface AuthMeResponse {
  sessionId: string;
  user: AuthUser;
  scopes: UserScope[];
}

export interface ApiErrorResponse {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface CursorPage {
  hasMore: boolean;
  nextCursor: string | null;
}

export interface WorkInstructionListItem {
  instructionId: string;
  title: string;
  machine: {
    id: string;
    name: string;
    line: string;
  };
  publishedVersion: {
    version: number;
    publishedAt: string | null;
    changeSummary?: string | null;
  };
}

export interface WorkInstructionListResponse {
  items: WorkInstructionListItem[];
}

export interface WorkInstructionResponse {
  instructionId: string;
  title: string;
  machineId: string;
  publishedVersion: {
    version: number;
    content: unknown;
    publishedAt: string;
    changeSummary?: string | null;
  };
  signatureRequirement: {
    required: boolean;
    meaning: string;
  };
}

export interface WorkInstructionVersionItem {
  version: number;
  status: "draft" | "published" | "archived" | string;
  publishedAt: string | null;
  createdAt: string;
  changeSummary: string | null;
}

export interface WorkInstructionVersionListResponse {
  instructionId: string;
  line: string;
  items: WorkInstructionVersionItem[];
}

export interface WorkInstructionDiffChange {
  path: string;
  type: "added" | "removed" | "changed";
  before: unknown;
  after: unknown;
}

export interface WorkInstructionDiffResponse {
  instructionId: string;
  baseVersion: {
    version: number;
    status: string;
    publishedAt: string | null;
  };
  targetVersion: {
    version: number;
    status: string;
    publishedAt: string | null;
  };
  summary: {
    changedPaths: number;
  };
  changes: WorkInstructionDiffChange[];
}

export interface WorkInstructionPublishResponse {
  instructionId: string;
  versionId: string;
  version: number;
  publishedAt: string;
  changeSummary: string | null;
  archivedVersions: number;
  diffSummary: {
    baseVersion: number | null;
    targetVersion: number;
    changedPaths: number;
  };
  retraining: {
    enabled: boolean;
    dueAt: string | null;
    assignmentsCreated: number;
    skillId: string | null;
  };
}

export interface SignatureCreateResponse {
  signatureId: string;
  documentType: string;
  documentId: string;
  documentVersion: number;
  meaning: string;
  signedAt: string;
}

export interface AuditEventItem {
  id: string;
  entityType: string;
  entityId: string;
  action: string;
  actorUserId: string | null;
  occurredAt: string;
  metadata: unknown;
}

export interface AuditEventsResponse {
  items: AuditEventItem[];
  page: CursorPage;
}

export type SkillAssignmentStatus = "assigned" | "in_progress" | "completed";

export interface SkillItem {
  skillId: string;
  key: string;
  name: string;
  description: string | null;
  line: string;
  active: boolean;
  createdAt: string;
  createdBy: {
    id: string;
    displayName: string;
    email: string;
  };
}

export interface SkillListResponse {
  items: SkillItem[];
}

export interface SkillAssignmentItem {
  assignmentId: string;
  line: string;
  status: SkillAssignmentStatus;
  dueAt: string | null;
  completedAt: string | null;
  note: string | null;
  assignedAt: string;
  updatedAt: string;
  triggeredByInstructionVersionId: string | null;
  skill: {
    skillId: string;
    key: string;
    name: string;
    description: string | null;
    active: boolean;
  };
  assignee: {
    id: string;
    displayName: string;
    email: string;
  };
  assignedBy: {
    id: string;
    displayName: string;
    email: string;
  };
  completedBy: {
    id: string;
    displayName: string;
    email: string;
  } | null;
}

export interface SkillAssignmentListResponse {
  items: SkillAssignmentItem[];
  page: CursorPage;
}

export interface SkillMatrixSkill {
  skillId: string;
  key: string;
  name: string;
  description: string | null;
  active: boolean;
}

export interface SkillMatrixCell {
  assignmentId: string;
  userId: string;
  skillId: string;
  status: SkillAssignmentStatus;
  dueAt: string | null;
  completedAt: string | null;
  assignedAt: string;
}

export interface SkillMatrixSummaryItem {
  userId: string;
  assigned: number;
  inProgress: number;
  completed: number;
}

export interface SkillMatrixResponse {
  line: string;
  skills: SkillMatrixSkill[];
  users: Array<{
    id: string;
    displayName: string;
    email: string;
  }>;
  cells: SkillMatrixCell[];
  summary: SkillMatrixSummaryItem[];
}

export type SkillCreateResponse = SkillItem;
export type SkillAssignmentCreateResponse = SkillAssignmentItem;
export type SkillAssignmentUpdateResponse = SkillAssignmentItem;

export type MesKpiTrend = "up" | "down" | "flat";
export type MesKpiStatus = "on_track" | "watch" | "off_track";
export type MesKpiSourceDriver = "mock" | "http";

export interface MesKpiItem {
  kpiKey: string;
  label: string;
  value: number;
  unit: string;
  target: number;
  trend: MesKpiTrend;
  status: MesKpiStatus;
  machineId: string | null;
  capturedAt: string;
}

export interface MesKpiSnapshotResponse {
  line: string;
  machineId: string | null;
  windowMinutes: number;
  capturedAt: string;
  source: {
    driver: MesKpiSourceDriver;
    attempts: number;
    timeoutMs: number;
    maxAttempts: number;
  };
  items: MesKpiItem[];
  summary: {
    onTrack: number;
    watch: number;
    offTrack: number;
  };
}

export type MesWorkOrderStatus = "planned" | "in_progress" | "completed" | "cancelled";
export type MesWorkOrderOperationStatus = "planned" | "in_progress" | "completed" | "skipped";

export interface MesWorkOrderOperationItem {
  operationId: string;
  sequence: number;
  code: string;
  name: string;
  status: MesWorkOrderOperationStatus;
  assignedUser: {
    id: string;
    displayName: string;
    email: string;
  } | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MesWorkOrderItem {
  workOrderId: string;
  line: string;
  machineId: string | null;
  machine: {
    id: string;
    name: string;
    line: string;
  } | null;
  orderCode: string;
  partNumber: string;
  description: string | null;
  targetQuantity: number;
  priority: number;
  plannedDurationMinutes: number | null;
  producedQuantity: number;
  scrapQuantity: number;
  status: MesWorkOrderStatus;
  scheduledStartAt: string | null;
  scheduledEndAt: string | null;
  dueAt: string | null;
  schedulerNote: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: {
    id: string;
    displayName: string;
    email: string;
  };
  startedBy: {
    id: string;
    displayName: string;
    email: string;
  } | null;
  completedBy: {
    id: string;
    displayName: string;
    email: string;
  } | null;
  operations: MesWorkOrderOperationItem[];
}

export interface MesDispatchWorkOrderItem extends MesWorkOrderItem {
  isLate: boolean;
  conflictWorkOrderIds: string[];
  maintenanceWindowIds: string[];
  pmLockoutTaskIds: string[];
  isPlanningLocked: boolean;
}

export interface MesDispatchBoardResponse {
  line: string;
  summary: {
    planned: number;
    inProgress: number;
    completed: number;
    cancelled: number;
    latePlanned: number;
    conflicted: number;
    openExceptions: number;
    maintenanceWindows: number;
    pmLockouts: number;
    planningBlocked: number;
    totalTarget: number;
    totalProduced: number;
  };
  items: MesDispatchWorkOrderItem[];
}

export interface MesWorkOrderListResponse {
  items: MesWorkOrderItem[];
  page: CursorPage;
}

export interface MesWorkOrderDetailResponse extends MesWorkOrderItem {
  productionEvents: Array<{
    eventId: string;
    type: "good_count" | "scrap_count" | "hold" | "release" | "note";
    quantity: number | null;
    note: string | null;
    metadata: unknown;
    occurredAt: string;
    machineId: string | null;
    actor: {
      id: string;
      displayName: string;
      email: string;
    };
  }>;
  consumedLots: Array<{
    consumptionId: string;
    quantity: number;
    consumedAt: string;
    lot: {
      id: string;
      lotCode: string;
      partNumber: string;
    };
    actor: {
      id: string;
      displayName: string;
      email: string;
    };
  }>;
}

export interface MesProductionEventCreateResponse {
  event: {
    eventId: string;
    workOrderId: string;
    line: string;
    machineId: string | null;
    actorUserId: string;
    type: "good_count" | "scrap_count" | "hold" | "release" | "note";
    quantity: number | null;
    note: string | null;
    metadata: unknown;
    occurredAt: string;
    createdAt: string;
  };
  workOrder: MesWorkOrderItem;
}

export interface MesOperationUpdateResponse {
  operationId: string;
  workOrderId: string;
  sequence: number;
  code: string;
  name: string;
  status: MesWorkOrderOperationStatus;
  assignedUser: {
    id: string;
    displayName: string;
    email: string;
  } | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MesDowntimeEventItem {
  eventId: string;
  line: string;
  machineId: string | null;
  workOrderId: string | null;
  reasonCode: string;
  comment: string | null;
  startedAt: string;
  endedAt: string | null;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
}

export type MesDowntimeCreateResponse = MesDowntimeEventItem;
export type MesDowntimeCloseResponse = MesDowntimeEventItem;

export interface MesOeeSummaryResponse {
  line: string;
  machineId: string | null;
  windowMinutes: number;
  capturedAt: string;
  counts: {
    good: number;
    scrap: number;
    total: number;
    target: number;
  };
  downtime: {
    minutes: number;
    events: number;
  };
  factors: {
    availability: number;
    performance: number;
    quality: number;
  };
  percentages: {
    availability: number;
    performance: number;
    quality: number;
    oee: number;
  };
}

export interface MesQualityCheckItem {
  checkId: string;
  line: string;
  machineId: string | null;
  workOrderId: string | null;
  checkpoint: string;
  result: "pass" | "fail" | "hold";
  measuredValue: number | null;
  measuredUnit: string | null;
  note: string | null;
  checkedAt: string;
  createdAt: string;
  createdBy: {
    id: string;
    displayName: string;
    email: string;
  };
}

export interface MesQualityCheckListResponse {
  items: MesQualityCheckItem[];
}

export type MesQualityCheckCreateResponse = MesQualityCheckItem;

export interface MesNonconformanceItem {
  nonconformanceId: string;
  line: string;
  machineId: string | null;
  workOrderId: string | null;
  lotId: string | null;
  category: string;
  severity: string;
  status: "open" | "contained" | "resolved" | "closed";
  description: string;
  disposition: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: {
    id: string;
    displayName: string;
    email: string;
  };
  resolvedBy: {
    id: string;
    displayName: string;
    email: string;
  } | null;
}

export interface MesNonconformanceListResponse {
  items: MesNonconformanceItem[];
}

export type MesNonconformanceCreateResponse = MesNonconformanceItem;
export type MesNonconformanceUpdateResponse = MesNonconformanceItem;

export type MesExceptionStatus = "open" | "acknowledged" | "resolved";

export interface MesExceptionItem {
  exceptionId: string;
  line: string;
  machineId: string | null;
  workOrderId: string | null;
  type: string;
  severity: "low" | "medium" | "high" | "critical" | string;
  title: string;
  description: string | null;
  status: MesExceptionStatus;
  ackDueAt: string | null;
  resolveDueAt: string | null;
  escalationLevel: number;
  lastEscalatedAt: string | null;
  acknowledgementNote: string | null;
  resolutionNote: string | null;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
  raisedBy: {
    id: string;
    displayName: string;
    email: string;
  };
  ownerUserId: string | null;
  owner: {
    id: string;
    displayName: string;
    email: string;
  } | null;
  snoozedUntil: string | null;
  snoozeReason: string | null;
  acknowledgedBy: {
    id: string;
    displayName: string;
    email: string;
  } | null;
  resolvedBy: {
    id: string;
    displayName: string;
    email: string;
  } | null;
}

export interface MesExceptionListResponse {
  items: MesExceptionItem[];
  page: CursorPage;
}

export type MesExceptionCreateResponse = MesExceptionItem;
export type MesExceptionUpdateResponse = MesExceptionItem;

export interface MesExceptionBulkResultItem {
  exceptionId: string;
  success: boolean;
  error?: {
    code: string;
    message: string;
  };
  exception?: MesExceptionItem;
}

export interface MesExceptionBulkResponse {
  line: string;
  summary: {
    total: number;
    success: number;
    failed: number;
  };
  results: MesExceptionBulkResultItem[];
}

export interface MesExceptionEscalationPolicy {
  policyId: string | null;
  line: string;
  acknowledgeWithinMinutes: number;
  resolveWithinMinutes: number;
  escalationIntervalMinutes: number;
  escalationRoles: string[];
  active: boolean;
  createdAt: string | null;
  updatedAt: string | null;
  createdBy: {
    id: string;
    displayName: string;
    email: string;
  } | null;
  updatedBy: {
    id: string;
    displayName: string;
    email: string;
  } | null;
}

export interface MesExceptionEscalationEventItem {
  eventId: string;
  exceptionId: string;
  line: string;
  reason: string;
  escalationLevel: number;
  escalatedToRole: string;
  dueAt: string | null;
  metadata: unknown;
  createdAt: string;
  triggeredBy: {
    id: string;
    displayName: string;
    email: string;
  } | null;
  exception: {
    exceptionId: string;
    status: MesExceptionStatus;
    title: string;
    severity: string;
    line: string;
  };
}

export interface MesExceptionEscalationListResponse {
  items: MesExceptionEscalationEventItem[];
}

export type MesExceptionEscalationPolicyResponse = MesExceptionEscalationPolicy;

export type MesShiftHandoverStatus = "draft" | "signed_off";

export interface MesShiftHandoverEntryItem {
  entryId: string;
  handoverId: string;
  line: string;
  category: string;
  priority: "low" | "medium" | "high" | "critical" | string;
  title: string;
  details: string | null;
  exceptionId: string | null;
  carriedForward: boolean;
  resolved: boolean;
  createdAt: string;
  updatedAt: string;
  createdBy: {
    id: string;
    displayName: string;
    email: string;
  };
  exception: {
    exceptionId: string;
    status: MesExceptionStatus;
    title: string;
    severity: string;
    createdAt: string;
  } | null;
}

export interface MesShiftHandoverItem {
  handoverId: string;
  line: string;
  shiftCode: "A" | "B" | "C" | string;
  status: MesShiftHandoverStatus;
  startedAt: string;
  endedAt: string;
  summary: string | null;
  sourceTemplateId: string | null;
  signedOffAt: string | null;
  createdAt: string;
  updatedAt: string;
  entryCount: number;
  createdBy: {
    id: string;
    displayName: string;
    email: string;
  };
  signedOffBy: {
    id: string;
    displayName: string;
    email: string;
  } | null;
  entries?: MesShiftHandoverEntryItem[];
}

export interface MesShiftHandoverListResponse {
  items: MesShiftHandoverItem[];
}

export interface MesCurrentShiftHandoverResponse {
  handover: MesShiftHandoverItem | null;
}

export type MesShiftHandoverCreateResponse = MesShiftHandoverItem;
export type MesShiftHandoverDetailResponse = MesShiftHandoverItem;
export type MesShiftHandoverSignoffResponse = MesShiftHandoverItem;
export type MesShiftHandoverEntryCreateResponse = MesShiftHandoverEntryItem;

export interface MesShiftHandoverTemplateEntry {
  category: string;
  priority: "low" | "medium" | "high" | "critical" | string;
  title: string;
  details: string | null;
}

export interface MesShiftHandoverTemplateItem {
  templateId: string;
  line: string;
  name: string;
  shiftCode: "A" | "B" | "C" | string;
  durationMinutes: number;
  summaryTemplate: string | null;
  entryTemplates: MesShiftHandoverTemplateEntry[];
  createdAt: string;
  updatedAt: string;
  createdBy: {
    id: string;
    displayName: string;
    email: string;
  };
  updatedBy: {
    id: string;
    displayName: string;
    email: string;
  } | null;
}

export interface MesShiftHandoverTemplateListResponse {
  items: MesShiftHandoverTemplateItem[];
}

export interface MesHandoverPrintSummaryResponse {
  handover: MesShiftHandoverItem;
  summary: {
    generatedAt: string;
    totalEntries: number;
    unresolvedEntries: number;
    carriedForwardEntries: number;
    unresolvedExceptions: Array<{
      entryId: string;
      exceptionId: string | null;
      title: string;
      severity: string;
      status: string;
      ageMinutes: number;
    }>;
  };
  printable: {
    title: string;
    line: string;
    shiftCode: string;
    startedAt: string;
    endedAt: string;
    signedOffAt: string | null;
  };
}

export interface MesPlannerTemplateItem {
  templateId: string;
  line: string;
  name: string;
  description: string | null;
  scheduleDefaults: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  createdBy: {
    id: string;
    displayName: string;
    email: string;
  };
  updatedBy: {
    id: string;
    displayName: string;
    email: string;
  } | null;
}

export interface MesPlannerTemplateListResponse {
  items: MesPlannerTemplateItem[];
}

export interface MesDispatchBulkScheduleResultItem {
  workOrderId: string;
  success: boolean;
  dryRun: boolean;
  error?: {
    code: string;
    message: string;
  };
  workOrder?: MesWorkOrderItem;
}

export interface MesDispatchBulkScheduleResponse {
  line: string;
  dryRun: boolean;
  summary: {
    total: number;
    success: number;
    failed: number;
  };
  results: MesDispatchBulkScheduleResultItem[];
}

export interface MesPreferenceItem {
  preferenceId: string;
  line: string;
  namespace: string;
  payload: unknown;
  createdAt: string;
  updatedAt: string;
}

export interface MesPreferenceResponse {
  line: string;
  namespace: string;
  preference: MesPreferenceItem | null;
  payload: unknown;
}

export interface MesMyWorkResponse {
  line: string;
  generatedAt: string;
  dueWindowDays: number;
  summary: {
    exceptions: number;
    retrainingDueSoon: number;
    assignedOperations: number;
    pendingHandovers: number;
  };
  exceptions: MesExceptionItem[];
  retrainingDueSoon: Array<{
    assignmentId: string;
    skillId: string;
    skillKey: string;
    skillName: string;
    status: SkillAssignmentStatus;
    dueAt: string | null;
    updatedAt: string;
  }>;
  assignedOperations: Array<{
    operationId: string;
    status: MesWorkOrderOperationStatus;
    sequence: number;
    code: string;
    name: string;
    workOrder: {
      workOrderId: string;
      orderCode: string;
      partNumber: string;
      status: MesWorkOrderStatus;
      scheduledStartAt: string | null;
      dueAt: string | null;
    };
  }>;
  pendingHandovers: MesShiftHandoverItem[];
}

export interface MesChangeoverStandardItem {
  standardId: string;
  line: string;
  machineId: string | null;
  name: string;
  description: string | null;
  expectedMinutes: number;
  steps: string[];
  active: boolean;
  createdAt: string;
  updatedAt: string;
  createdBy: {
    id: string;
    displayName: string;
    email: string;
  };
}

export interface MesChangeoverStandardListResponse {
  items: MesChangeoverStandardItem[];
}

export type MesChangeoverStandardCreateResponse = MesChangeoverStandardItem;
export type MesChangeoverStandardUpdateResponse = MesChangeoverStandardItem;

export type MesChangeoverRunStatus = "planned" | "in_progress" | "completed" | "cancelled";

export interface MesChangeoverRunItem {
  runId: string;
  line: string;
  machineId: string | null;
  workOrderId: string | null;
  standardId: string | null;
  status: MesChangeoverRunStatus;
  plannedStartAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
  expectedMinutes: number;
  actualMinutes: number | null;
  setupLossMinutes: number | null;
  note: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: {
    id: string;
    displayName: string;
    email: string;
  };
  closedBy: {
    id: string;
    displayName: string;
    email: string;
  } | null;
  standard: {
    standardId: string;
    name: string;
    expectedMinutes: number;
  } | null;
}

export interface MesChangeoverRunListResponse {
  summary: {
    planned: number;
    inProgress: number;
    completed: number;
    cancelled: number;
    totalSetupLossMinutes: number;
    positiveSetupLossMinutes: number;
  };
  items: MesChangeoverRunItem[];
}

export type MesChangeoverRunCreateResponse = MesChangeoverRunItem;
export type MesChangeoverRunUpdateResponse = MesChangeoverRunItem;

export type MesMaintenanceWindowStatus = "scheduled" | "completed" | "cancelled";

export interface MesMaintenanceWindowItem {
  windowId: string;
  line: string;
  machineId: string | null;
  title: string;
  reason: string | null;
  startsAt: string;
  endsAt: string;
  status: MesMaintenanceWindowStatus;
  closedAt: string | null;
  closureNote: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: {
    id: string;
    displayName: string;
    email: string;
  };
  closedBy: {
    id: string;
    displayName: string;
    email: string;
  } | null;
}

export interface MesMaintenanceWindowListResponse {
  items: MesMaintenanceWindowItem[];
}

export type MesMaintenanceWindowCreateResponse = MesMaintenanceWindowItem;
export type MesMaintenanceWindowUpdateResponse = MesMaintenanceWindowItem;

export type MesPmTaskStatus = "open" | "in_progress" | "resolved" | "cancelled";

export interface MesPmTaskItem {
  taskId: string;
  line: string;
  machineId: string | null;
  title: string;
  description: string | null;
  dueAt: string | null;
  status: MesPmTaskStatus;
  lockPlanning: boolean;
  resolvedAt: string | null;
  resolutionNote: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: {
    id: string;
    displayName: string;
    email: string;
  };
  resolvedBy: {
    id: string;
    displayName: string;
    email: string;
  } | null;
}

export interface MesPmTaskListResponse {
  items: MesPmTaskItem[];
}

export type MesPmTaskCreateResponse = MesPmTaskItem;
export type MesPmTaskUpdateResponse = MesPmTaskItem;

export interface MesMaterialLotItem {
  lotId: string;
  line: string;
  lotCode: string;
  partNumber: string;
  supplier: string | null;
  quantityReceived: number;
  quantityRemaining: number;
  receivedAt: string;
  createdAt: string;
  receivedBy: {
    id: string;
    displayName: string;
    email: string;
  };
}

export interface MesMaterialLotListResponse {
  items: MesMaterialLotItem[];
}

export interface MesLotConsumptionCreateResponse {
  consumptionId: string;
  workOrderId: string;
  quantity: number;
  consumedAt: string;
  lot: {
    id: string;
    lotCode: string;
    partNumber: string;
  };
  actor: {
    id: string;
    displayName: string;
    email: string;
  };
}

export interface MesGenealogyResponse {
  workOrder: {
    workOrderId: string;
    line: string;
    orderCode: string;
    partNumber: string;
  };
  lots: Array<{
    consumptionId: string;
    quantity: number;
    consumedAt: string;
    lot: {
      id: string;
      lotCode: string;
      partNumber: string;
      supplier: string | null;
    };
    actor: {
      id: string;
      displayName: string;
      email: string;
    };
  }>;
  nonconformances: Array<{
    nonconformanceId: string;
    status: "open" | "contained" | "resolved" | "closed";
    category: string;
    severity: string;
    description: string;
    lotId: string | null;
    createdAt: string;
    createdBy: {
      id: string;
      displayName: string;
      email: string;
    };
  }>;
}

export type MesWorkOrderCreateResponse = MesWorkOrderItem;
export type MesWorkOrderStatusUpdateResponse = MesWorkOrderItem;
