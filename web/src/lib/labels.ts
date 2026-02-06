const issueStatusLabels: Record<string, string> = {
  open: "Open",
  in_progress: "In Progress",
  resolved: "Resolved",
  closed: "Closed",
};

const feedTypeLabels: Record<string, string> = {
  call_for_help: "Call for Help",
  announcement: "Announcement",
};

const assetTypeLabels: Record<string, string> = {
  machine: "Machine",
  workstation: "Workstation",
  line: "Line",
};

const entityTypeLabels: Record<string, string> = {
  work_instruction: "Work Instruction",
  issue: "Issue",
};

const priorityLabels: Record<string, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  critical: "Critical",
};

const skillAssignmentStatusLabels: Record<string, string> = {
  assigned: "Assigned",
  in_progress: "In Progress",
  completed: "Completed",
};

const huddleCardStatusLabels: Record<string, string> = {
  open: "Open",
  in_progress: "In Progress",
  blocked: "Blocked",
  done: "Done",
};

const mesKpiStatusLabels: Record<string, string> = {
  on_track: "On Track",
  watch: "Watch",
  off_track: "Off Track",
};

const mesKpiTrendLabels: Record<string, string> = {
  up: "Up",
  down: "Down",
  flat: "Flat",
};

const mesWorkOrderStatusLabels: Record<string, string> = {
  planned: "Planned",
  in_progress: "In Progress",
  completed: "Completed",
  cancelled: "Cancelled",
};

const mesWorkOrderOperationStatusLabels: Record<string, string> = {
  planned: "Planned",
  in_progress: "In Progress",
  completed: "Completed",
  skipped: "Skipped",
};

const errorCodeLabels: Record<string, string> = {
  ACCOUNT_LOCKED: "Account Locked",
  RATE_LIMITED: "Rate Limited",
  INVALID_CREDENTIALS: "Invalid Credentials",
  UNAUTHORIZED: "Unauthorized",
  FORBIDDEN: "Forbidden",
  NOT_FOUND: "Not Found",
  UNKNOWN: "Unknown Error",
};

export function issueStatusLabel(status: string): string {
  return issueStatusLabels[status] ?? status;
}

export function feedTypeLabel(type: string): string {
  return feedTypeLabels[type] ?? type;
}

export function assetTypeLabel(type: string): string {
  return assetTypeLabels[type] ?? type;
}

export function entityTypeLabel(type: string): string {
  return entityTypeLabels[type] ?? type;
}

export function priorityLabel(priority: string): string {
  return priorityLabels[priority] ?? priority;
}

export function skillAssignmentStatusLabel(status: string): string {
  return skillAssignmentStatusLabels[status] ?? status;
}

export function huddleCardStatusLabel(status: string): string {
  return huddleCardStatusLabels[status] ?? status;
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
