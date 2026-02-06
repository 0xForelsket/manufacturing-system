const OFFLINE_QUEUE_STORAGE_KEY = "cwp.offlineQueue.v1";

interface OfflineQueueBase {
  operationId: string;
  entityType: "issue" | "form_submission" | "feed_post";
  entityId: string;
  baseVersion: number;
  timestampLocal: string;
}

export interface IssueCreateOfflineOperation extends OfflineQueueBase {
  type: "issue.create";
  payload: {
    machineId: string;
    category: string;
    priority: "low" | "medium" | "high";
    title: string;
    description: string;
    operationId: string;
  };
}

export interface FormSubmitOfflineOperation extends OfflineQueueBase {
  type: "form.submit";
  payload: {
    templateId: string;
    machineId: string;
    values: Array<{ key: string; value: string | number | boolean }>;
    operationId: string;
  };
}

export interface IssueStatusUpdateOfflineOperation extends OfflineQueueBase {
  type: "issue.status.update";
  payload: {
    issueId: string;
    machineId: string;
    status: "open" | "in_progress" | "resolved" | "closed";
    note?: string;
    operationId: string;
  };
}

export interface FeedCreateOfflineOperation extends OfflineQueueBase {
  type: "feed.create";
  payload: {
    type: "announcement" | "call_for_help";
    line: string;
    machineId?: string;
    title: string;
    message: string;
    operationId: string;
  };
}

export type OfflineQueueOperation =
  | IssueCreateOfflineOperation
  | FormSubmitOfflineOperation
  | IssueStatusUpdateOfflineOperation
  | FeedCreateOfflineOperation;

function hasWindowStorage(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseQueue(raw: string | null): OfflineQueueOperation[] {
  if (!raw) {
    return [];
  }

  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }

    return parsed.filter((item): item is OfflineQueueOperation => {
      if (!isRecord(item)) {
        return false;
      }

      return (
        typeof item.operationId === "string" &&
        typeof item.type === "string" &&
        typeof item.entityType === "string" &&
        typeof item.entityId === "string" &&
        typeof item.baseVersion === "number" &&
        typeof item.timestampLocal === "string" &&
        isRecord(item.payload)
      );
    });
  } catch {
    return [];
  }
}

function writeQueue(queue: OfflineQueueOperation[]): void {
  if (!hasWindowStorage()) {
    return;
  }

  window.localStorage.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(queue));
}

export function readOfflineQueue(): OfflineQueueOperation[] {
  if (!hasWindowStorage()) {
    return [];
  }

  const raw = window.localStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY);
  return parseQueue(raw);
}

export function getOfflineQueueCount(): number {
  return readOfflineQueue().length;
}

export function enqueueOfflineOperation(operation: OfflineQueueOperation): void {
  const nextQueue = [...readOfflineQueue(), operation];
  writeQueue(nextQueue);
}

export function removeOfflineOperation(operationId: string): void {
  const nextQueue = readOfflineQueue().filter((item) => item.operationId !== operationId);
  writeQueue(nextQueue);
}

export function replaceOfflineQueue(operations: OfflineQueueOperation[]): void {
  writeQueue(operations);
}
