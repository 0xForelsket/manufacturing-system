const entityTypeLabels: Record<string, string> = {
  work_instruction: "Work Instruction",
  skill: "Skill",
  skill_assignment: "Skill Assignment",
  work_order: "Work Order",
  work_order_operation: "Work Order Operation",
  downtime_event: "Downtime Event",
  quality_check: "Quality Check",
  nonconformance: "Nonconformance",
  mes_exception: "MES Exception",
  exception_escalation_policy: "Exception Escalation Policy",
  exception_escalation_event: "Exception Escalation Event",
  shift_handover: "Shift Handover",
  shift_handover_entry: "Shift Handover Entry",
  changeover_standard: "Changeover Standard",
  changeover_run: "Changeover Run",
  maintenance_window: "Maintenance Window",
  pm_task: "PM Task",
  material_lot: "Material Lot",
  integration_sync_job: "Integration Sync Job"
};

const skillAssignmentStatusLabels: Record<string, string> = {
  assigned: "Assigned",
  in_progress: "In Progress",
  completed: "Completed"
};

const mesKpiStatusLabels: Record<string, string> = {
  on_track: "On Track",
  watch: "Watch",
  off_track: "Off Track"
};

const mesKpiTrendLabels: Record<string, string> = {
  up: "Up",
  down: "Down",
  flat: "Flat"
};

const mesWorkOrderStatusLabels: Record<string, string> = {
  planned: "Planned",
  in_progress: "In Progress",
  completed: "Completed",
  cancelled: "Cancelled"
};

const mesWorkOrderOperationStatusLabels: Record<string, string> = {
  planned: "Planned",
  in_progress: "In Progress",
  completed: "Completed",
  skipped: "Skipped"
};

const errorCodeLabels: Record<string, string> = {
  ACCOUNT_LOCKED: "Account Locked",
  RATE_LIMITED: "Rate Limited",
  INVALID_CREDENTIALS: "Invalid Credentials",
  UNAUTHORIZED: "Unauthorized",
  FORBIDDEN: "Forbidden",
  NOT_FOUND: "Not Found",
  UNKNOWN: "Unknown Error"
};

export function entityTypeLabel(type: string): string {
  return entityTypeLabels[type] ?? type;
}

export function skillAssignmentStatusLabel(status: string): string {
  return skillAssignmentStatusLabels[status] ?? status;
}

export function mesKpiStatusLabel(status: string): string {
  return mesKpiStatusLabels[status] ?? status;
}

export function mesKpiTrendLabel(trend: string): string {
  return mesKpiTrendLabels[trend] ?? trend;
}

export function mesWorkOrderStatusLabel(status: string): string {
  return mesWorkOrderStatusLabels[status] ?? status;
}

export function mesWorkOrderOperationStatusLabel(status: string): string {
  return mesWorkOrderOperationStatusLabels[status] ?? status;
}

export function errorCodeLabel(code: string): string {
  return errorCodeLabels[code] ?? code;
}

export function scopeDisplay(scopes: Array<{ scopeType: string; scopeValue: string }>): string {
  return scopes.map((s) => s.scopeValue).join(", ");
}
