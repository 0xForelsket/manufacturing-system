export type AssetType = "machine" | "workstation" | "line";

export type Permission =
  | "scan:read"
  | "work_instruction:read"
  | "work_instruction:manage"
  | "signature:create"
  | "issue:read"
  | "issue:create"
  | "issue:update"
  | "form:read"
  | "form:create"
  | "feed:read"
  | "feed:create"
  | "skill:read"
  | "skill:manage"
  | "skill:update_self"
  | "huddle:read"
  | "huddle:create"
  | "huddle:update"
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

export interface InstructionSummary {
  instructionId: string;
  title: string;
  version: number;
  status: string;
}

export interface ScanContextResponse {
  asset: {
    type: AssetType;
    id: string;
    name: string;
    line: string;
  };
  codeValue?: string;
  instructions: InstructionSummary[];
  quickActions: string[];
}

export type FormFieldType = "text" | "number" | "boolean" | "select";

export interface FormTemplateField {
  fieldId: string;
  key: string;
  label: string;
  type: FormFieldType;
  required: boolean;
  order: number;
  options: string[];
}

export interface FormTemplateSummary {
  templateId: string;
  machineId: string;
  title: string;
  description: string | null;
  status: "active" | "archived";
  createdAt: string;
  fields: FormTemplateField[];
  latestSubmission: {
    submissionId: string;
    status: string;
    createdAt: string;
    submittedBy: {
      id: string;
      displayName: string;
      email: string;
    };
  } | null;
}

export interface FormListResponse {
  items: FormTemplateSummary[];
}

export interface FormSubmissionResponse {
  submissionId: string;
  templateId: string;
  machineId: string;
  status: string;
  createdAt: string;
  valuesStored: number;
  operationReplayed?: boolean;
}

export interface WorkInstructionResponse {
  instructionId: string;
  title: string;
  machineId: string;
  publishedVersion: {
    version: number;
    content: unknown;
    publishedAt: string;
  };
  signatureRequirement: {
    required: boolean;
    meaning: string;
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

export interface IssueCreateResponse {
  issueId: string;
  status: string;
  createdAt: string;
  notificationQueued: boolean;
  notificationJobId?: string;
  notificationDriver?: "redis" | "memory";
  operationReplayed?: boolean;
}

export interface IssueActor {
  id: string;
  displayName: string;
  email: string;
}

export interface IssueListItem {
  issueId: string;
  machineId: string;
  category: string;
  priority: "low" | "medium" | "high" | "critical";
  title: string;
  description: string;
  status: "open" | "in_progress" | "resolved" | "closed";
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  reporter: IssueActor;
  assignee: IssueActor | null;
  resolvedBy: IssueActor | null;
}

export interface IssueListResponse {
  items: IssueListItem[];
}

export interface IssueUpdateResponse extends IssueListItem {
  operationReplayed?: boolean;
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
}

export type FeedPostType = "announcement" | "call_for_help";

export interface FeedPostItem {
  postId: string;
  type: FeedPostType;
  line: string;
  machineId: string | null;
  title: string;
  message: string;
  createdAt: string;
  author: {
    id: string;
    displayName: string;
    email: string;
  };
}

export interface FeedListResponse {
  items: FeedPostItem[];
}

export interface FeedCreateResponse extends FeedPostItem {
  operationReplayed?: boolean;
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

export type HuddleCardStatus = "open" | "in_progress" | "blocked" | "done";

export interface HuddleCardItem {
  cardId: string;
  line: string;
  title: string;
  description: string | null;
  status: HuddleCardStatus;
  dueAt: string | null;
  createdAt: string;
  updatedAt: string;
  owner: {
    id: string;
    displayName: string;
    email: string;
  } | null;
  createdBy: {
    id: string;
    displayName: string;
    email: string;
  };
}

export interface HuddleBoardResponse {
  line: string;
  users: Array<{
    id: string;
    displayName: string;
    email: string;
  }>;
  blockers: HuddleCardItem[];
  openIssues: Array<{
    issueId: string;
    machineId: string;
    machineName: string;
    title: string;
    status: "open" | "in_progress" | "resolved" | "closed";
    priority: "low" | "medium" | "high" | "critical";
    createdAt: string;
    assignee: {
      id: string;
      displayName: string;
      email: string;
    } | null;
    reporter: {
      id: string;
      displayName: string;
      email: string;
    };
  }>;
  callsForHelp: Array<{
    postId: string;
    line: string;
    machineId: string | null;
    title: string;
    message: string;
    createdAt: string;
    author: {
      id: string;
      displayName: string;
      email: string;
    };
  }>;
  summary: {
    openBlockers: number;
    inProgressBlockers: number;
    blockedBlockers: number;
    overdueBlockers: number;
    openIssues: number;
    callsForHelp: number;
  };
}

export type HuddleCardCreateResponse = HuddleCardItem;
export type HuddleCardUpdateResponse = HuddleCardItem;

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
}

export type MesExceptionCreateResponse = MesExceptionItem;
export type MesExceptionUpdateResponse = MesExceptionItem;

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
