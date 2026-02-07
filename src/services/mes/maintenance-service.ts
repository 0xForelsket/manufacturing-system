import {
  ChangeoverRunStatus,
  MaintenanceWindowStatus,
  PmTaskStatus,
  Prisma
} from "@prisma/client";
import { AppError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { createAuditEvent } from "../audit-service.js";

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

function canTransitionStatus<T extends string>(from: T, to: T, transitions: Record<T, T[]>): boolean {
  if (from === to) {
    return true;
  }
  return transitions[from].includes(to);
}

function calculateMinutesBetween(startedAt: Date, endedAt: Date): number {
  return Math.max(0, Math.round((endedAt.getTime() - startedAt.getTime()) / 60_000));
}

export interface CreateChangeoverStandardInput {
  actorUserId: string;
  line: string;
  machineId?: string;
  name: string;
  description?: string;
  expectedMinutes: number;
  steps?: string[];
}

export function createChangeoverStandard(input: CreateChangeoverStandardInput) {
  return prisma.$transaction(async (tx) => {
    const standard = await tx.changeoverStandard.create({
      data: {
        line: input.line,
        machineId: input.machineId,
        name: input.name.trim(),
        description: input.description?.trim(),
        expectedMinutes: input.expectedMinutes,
        steps: input.steps ? (input.steps as Prisma.InputJsonValue) : undefined,
        active: true,
        createdByUserId: input.actorUserId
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
      actorUserId: input.actorUserId,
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
}

export interface ListChangeoverStandardsInput {
  line: string;
  machineId?: string;
  active?: boolean;
  limit: number;
}

export function listChangeoverStandards(input: ListChangeoverStandardsInput) {
  return prisma.changeoverStandard.findMany({
    where: {
      line: input.line,
      machineId: input.machineId,
      active: input.active
    },
    orderBy: [{ active: "desc" }, { expectedMinutes: "asc" }, { createdAt: "desc" }],
    take: input.limit,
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
}

export interface UpdateChangeoverStandardInput {
  actorUserId: string;
  standardId: string;
  name?: string;
  description?: string | null;
  expectedMinutes?: number;
  steps?: string[];
  active?: boolean;
  assertLineAccess?: (line: string) => void;
}

export async function updateChangeoverStandard(input: UpdateChangeoverStandardInput) {
  const existing = await prisma.changeoverStandard.findUnique({
    where: { id: input.standardId },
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
    throw new AppError(404, "CHANGEOVER_STANDARD_NOT_FOUND", `Changeover standard ${input.standardId} not found`);
  }
  input.assertLineAccess?.(existing.line);

  return prisma.$transaction(async (tx) => {
    const next = await tx.changeoverStandard.update({
      where: { id: existing.id },
      data: {
        name: input.name === undefined ? undefined : input.name.trim(),
        description:
          input.description === undefined
            ? undefined
            : (input.description?.trim() || null),
        expectedMinutes: input.expectedMinutes,
        steps: input.steps === undefined ? undefined : (input.steps as Prisma.InputJsonValue),
        active: input.active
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
      actorUserId: input.actorUserId,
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
}

export interface CreateChangeoverRunInput {
  actorUserId: string;
  line: string;
  machineId?: string;
  workOrderId?: string;
  standardId?: string;
  plannedStartAt?: Date;
  expectedMinutes?: number;
  note?: string;
  assertMachineLine?: (machineId: string, line: string) => Promise<void>;
}

export async function createChangeoverRun(input: CreateChangeoverRunInput) {
  const [workOrder, standard] = await Promise.all([
    input.workOrderId
      ? prisma.workOrder.findUnique({
          where: { id: input.workOrderId },
          select: {
            id: true,
            line: true,
            machineId: true
          }
        })
      : Promise.resolve(null),
    input.standardId
      ? prisma.changeoverStandard.findUnique({
          where: { id: input.standardId },
          select: {
            id: true,
            line: true,
            machineId: true,
            expectedMinutes: true
          }
        })
      : Promise.resolve(null)
  ]);

  if (input.workOrderId && !workOrder) {
    throw new AppError(404, "WORK_ORDER_NOT_FOUND", `Work order ${input.workOrderId} not found`);
  }

  if (workOrder && workOrder.line !== input.line) {
    throw new AppError(409, "WORK_ORDER_LINE_MISMATCH", `Work order ${workOrder.id} is assigned to ${workOrder.line}, not ${input.line}`);
  }

  if (input.standardId && !standard) {
    throw new AppError(404, "CHANGEOVER_STANDARD_NOT_FOUND", `Changeover standard ${input.standardId} not found`);
  }

  if (standard && standard.line !== input.line) {
    throw new AppError(409, "CHANGEOVER_STANDARD_LINE_MISMATCH", `Standard ${standard.id} is assigned to ${standard.line}, not ${input.line}`);
  }

  const expectedMinutes = input.expectedMinutes ?? standard?.expectedMinutes;
  if (!expectedMinutes) {
    throw new AppError(422, "VALIDATION_ERROR", "expectedMinutes is required when no standard is provided");
  }

  const machineId = input.machineId ?? workOrder?.machineId ?? standard?.machineId ?? undefined;
  if (machineId) {
    await input.assertMachineLine?.(machineId, input.line);
  }

  const created = await prisma.$transaction(async (tx) => {
    const run = await tx.changeoverRun.create({
      data: {
        line: input.line,
        machineId,
        workOrderId: input.workOrderId,
        standardId: input.standardId,
        status: ChangeoverRunStatus.planned,
        plannedStartAt: input.plannedStartAt,
        expectedMinutes,
        note: input.note?.trim(),
        createdByUserId: input.actorUserId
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
      actorUserId: input.actorUserId,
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

  return {
    created,
    machineId
  };
}

export interface ListChangeoverRunsInput {
  line: string;
  status?: ChangeoverRunStatus;
  machineId?: string;
  workOrderId?: string;
  limit: number;
}

export async function listChangeoverRuns(input: ListChangeoverRunsInput) {
  const items = await prisma.changeoverRun.findMany({
    where: {
      line: input.line,
      status: input.status,
      machineId: input.machineId,
      workOrderId: input.workOrderId
    },
    orderBy: [{ status: "asc" }, { plannedStartAt: "asc" }, { createdAt: "desc" }],
    take: input.limit,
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

  return {
    summary,
    items
  };
}

export interface StartChangeoverRunInput {
  actorUserId: string;
  runId: string;
  startedAt?: Date;
  note?: string;
  assertLineAccess?: (line: string) => void;
}

export async function startChangeoverRun(input: StartChangeoverRunInput) {
  const existing = await prisma.changeoverRun.findUnique({
    where: { id: input.runId }
  });

  if (!existing) {
    throw new AppError(404, "CHANGEOVER_RUN_NOT_FOUND", `Changeover run ${input.runId} not found`);
  }
  input.assertLineAccess?.(existing.line);

  if (!canTransitionStatus(existing.status, ChangeoverRunStatus.in_progress, validChangeoverRunTransitions)) {
    throw new AppError(409, "INVALID_CHANGEOVER_RUN_STATUS_TRANSITION", `Cannot transition ${existing.status} -> in_progress`);
  }

  return prisma.$transaction(async (tx) => {
    const next = await tx.changeoverRun.update({
      where: { id: existing.id },
      data: {
        status: ChangeoverRunStatus.in_progress,
        startedAt: existing.startedAt ?? input.startedAt ?? new Date(),
        note: input.note === undefined ? existing.note : (input.note.trim() || null)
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
      actorUserId: input.actorUserId,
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
}

export interface CompleteChangeoverRunInput {
  actorUserId: string;
  runId: string;
  endedAt?: Date;
  note?: string;
  assertLineAccess?: (line: string) => void;
}

export async function completeChangeoverRun(input: CompleteChangeoverRunInput) {
  const existing = await prisma.changeoverRun.findUnique({
    where: { id: input.runId }
  });

  if (!existing) {
    throw new AppError(404, "CHANGEOVER_RUN_NOT_FOUND", `Changeover run ${input.runId} not found`);
  }
  input.assertLineAccess?.(existing.line);

  if (!canTransitionStatus(existing.status, ChangeoverRunStatus.completed, validChangeoverRunTransitions)) {
    throw new AppError(409, "INVALID_CHANGEOVER_RUN_STATUS_TRANSITION", `Cannot transition ${existing.status} -> completed`);
  }

  const startedAt = existing.startedAt ?? new Date();
  const endedAt = input.endedAt ?? new Date();
  if (endedAt.getTime() < startedAt.getTime()) {
    throw new AppError(409, "INVALID_CHANGEOVER_TIMESTAMPS", "endedAt cannot be earlier than startedAt");
  }

  const actualMinutes = calculateMinutesBetween(startedAt, endedAt);
  const setupLossMinutes = actualMinutes - existing.expectedMinutes;

  return prisma.$transaction(async (tx) => {
    const next = await tx.changeoverRun.update({
      where: { id: existing.id },
      data: {
        status: ChangeoverRunStatus.completed,
        startedAt,
        endedAt,
        actualMinutes,
        setupLossMinutes,
        note: input.note === undefined ? existing.note : (input.note.trim() || null),
        closedByUserId: input.actorUserId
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
      actorUserId: input.actorUserId,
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
}

export interface CreateMaintenanceWindowInput {
  actorUserId: string;
  line: string;
  machineId?: string;
  title: string;
  reason?: string;
  startsAt: Date;
  endsAt: Date;
}

export async function createMaintenanceWindow(input: CreateMaintenanceWindowInput) {
  if (input.endsAt.getTime() <= input.startsAt.getTime()) {
    throw new AppError(422, "INVALID_MAINTENANCE_WINDOW", "endsAt must be greater than startsAt");
  }

  return prisma.$transaction(async (tx) => {
    const window = await tx.maintenanceWindow.create({
      data: {
        line: input.line,
        machineId: input.machineId,
        title: input.title.trim(),
        reason: input.reason?.trim() || null,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        createdByUserId: input.actorUserId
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
      actorUserId: input.actorUserId,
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
}

export interface ListMaintenanceWindowsInput {
  line: string;
  machineId?: string;
  status?: MaintenanceWindowStatus;
  includePast: boolean;
  limit: number;
}

export function listMaintenanceWindows(input: ListMaintenanceWindowsInput) {
  return prisma.maintenanceWindow.findMany({
    where: {
      line: input.line,
      machineId: input.machineId,
      status: input.status,
      endsAt: input.includePast ? undefined : { gte: new Date() }
    },
    orderBy: [{ status: "asc" }, { startsAt: "asc" }, { createdAt: "desc" }],
    take: input.limit,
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
}

export interface UpdateMaintenanceWindowStatusInput {
  actorUserId: string;
  windowId: string;
  status: MaintenanceWindowStatus;
  closureNote?: string;
  assertLineAccess?: (line: string) => void;
}

export async function updateMaintenanceWindowStatus(input: UpdateMaintenanceWindowStatusInput) {
  const existing = await prisma.maintenanceWindow.findUnique({
    where: { id: input.windowId }
  });

  if (!existing) {
    throw new AppError(404, "MAINTENANCE_WINDOW_NOT_FOUND", `Maintenance window ${input.windowId} not found`);
  }
  input.assertLineAccess?.(existing.line);

  if (!canTransitionStatus(existing.status, input.status, validMaintenanceWindowTransitions)) {
    throw new AppError(
      409,
      "INVALID_MAINTENANCE_WINDOW_STATUS_TRANSITION",
      `Cannot transition ${existing.status} -> ${input.status}`
    );
  }

  const shouldClose = input.status === MaintenanceWindowStatus.completed || input.status === MaintenanceWindowStatus.cancelled;
  return prisma.$transaction(async (tx) => {
    const next = await tx.maintenanceWindow.update({
      where: { id: existing.id },
      data: {
        status: input.status,
        closedAt: shouldClose ? new Date() : existing.closedAt,
        closedByUserId: shouldClose ? input.actorUserId : existing.closedByUserId,
        closureNote:
          input.closureNote === undefined ? existing.closureNote : (input.closureNote.trim() || null)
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
      actorUserId: input.actorUserId,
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
}

export interface CreatePmTaskInput {
  actorUserId: string;
  line: string;
  machineId?: string;
  title: string;
  description?: string;
  dueAt?: Date;
  lockPlanning: boolean;
}

export function createPmTask(input: CreatePmTaskInput) {
  return prisma.$transaction(async (tx) => {
    const task = await tx.pmTask.create({
      data: {
        line: input.line,
        machineId: input.machineId,
        title: input.title.trim(),
        description: input.description?.trim() || null,
        dueAt: input.dueAt,
        status: PmTaskStatus.open,
        lockPlanning: input.lockPlanning,
        createdByUserId: input.actorUserId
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
      actorUserId: input.actorUserId,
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
}

export interface ListPmTasksInput {
  line: string;
  machineId?: string;
  status?: PmTaskStatus;
  lockPlanning?: boolean;
  limit: number;
}

export function listPmTasks(input: ListPmTasksInput) {
  return prisma.pmTask.findMany({
    where: {
      line: input.line,
      machineId: input.machineId,
      status: input.status,
      lockPlanning: input.lockPlanning
    },
    orderBy: [{ status: "asc" }, { dueAt: "asc" }, { createdAt: "desc" }],
    take: input.limit,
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
}

export interface UpdatePmTaskStatusInput {
  actorUserId: string;
  taskId: string;
  status: PmTaskStatus;
  lockPlanning?: boolean;
  resolutionNote?: string;
  assertLineAccess?: (line: string) => void;
}

export async function updatePmTaskStatus(input: UpdatePmTaskStatusInput) {
  const existing = await prisma.pmTask.findUnique({
    where: { id: input.taskId }
  });

  if (!existing) {
    throw new AppError(404, "PM_TASK_NOT_FOUND", `PM task ${input.taskId} not found`);
  }
  input.assertLineAccess?.(existing.line);

  if (!canTransitionStatus(existing.status, input.status, validPmTaskTransitions)) {
    throw new AppError(
      409,
      "INVALID_PM_TASK_STATUS_TRANSITION",
      `Cannot transition ${existing.status} -> ${input.status}`
    );
  }

  const resolving = input.status === PmTaskStatus.resolved || input.status === PmTaskStatus.cancelled;
  if (resolving && existing.status !== input.status && !input.resolutionNote?.trim()) {
    throw new AppError(422, "PM_RESOLUTION_NOTE_REQUIRED", "resolutionNote is required when resolving or cancelling PM tasks");
  }

  return prisma.$transaction(async (tx) => {
    const next = await tx.pmTask.update({
      where: { id: existing.id },
      data: {
        status: input.status,
        lockPlanning: input.lockPlanning === undefined ? undefined : input.lockPlanning,
        resolvedAt: resolving ? new Date() : existing.resolvedAt,
        resolvedByUserId: resolving ? input.actorUserId : existing.resolvedByUserId,
        resolutionNote:
          input.resolutionNote === undefined
            ? existing.resolutionNote
            : (input.resolutionNote.trim() || null)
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
      actorUserId: input.actorUserId,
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
}
