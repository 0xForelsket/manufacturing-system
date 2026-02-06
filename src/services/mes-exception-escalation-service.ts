import { MesExceptionStatus, Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { createAuditEvent } from "./audit-service.js";

export const DEFAULT_EXCEPTION_ESCALATION_POLICY = {
  acknowledgeWithinMinutes: 30,
  resolveWithinMinutes: 240,
  escalationIntervalMinutes: 30,
  escalationRoles: ["supervisor", "department_manager", "plant_admin"] as const
};

export interface ExceptionEscalationPolicyConfig {
  acknowledgeWithinMinutes: number;
  resolveWithinMinutes: number;
  escalationIntervalMinutes: number;
  escalationRoles: string[];
}

export interface EscalationEventResult {
  eventId: string;
  exceptionId: string;
  line: string;
  reason: "acknowledgement_overdue" | "resolution_overdue";
  escalationLevel: number;
  escalatedToRole: string;
}

export interface ProcessExceptionEscalationsResult {
  scanned: number;
  escalated: number;
  events: EscalationEventResult[];
}

export interface ProcessExceptionEscalationsOptions {
  line?: string;
  now?: Date;
  limit?: number;
}

export function normalizeEscalationRoles(input: Prisma.JsonValue | null | undefined): string[] {
  if (!Array.isArray(input)) {
    return [...DEFAULT_EXCEPTION_ESCALATION_POLICY.escalationRoles];
  }

  const roles = input
    .filter((entry): entry is string => typeof entry === "string")
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0);

  if (roles.length === 0) {
    return [...DEFAULT_EXCEPTION_ESCALATION_POLICY.escalationRoles];
  }

  return Array.from(new Set(roles));
}

function effectivePolicy(policy: {
  acknowledgeWithinMinutes: number;
  resolveWithinMinutes: number;
  escalationIntervalMinutes: number;
  escalationRoles: Prisma.JsonValue;
} | null): ExceptionEscalationPolicyConfig {
  if (!policy) {
    return {
      acknowledgeWithinMinutes: DEFAULT_EXCEPTION_ESCALATION_POLICY.acknowledgeWithinMinutes,
      resolveWithinMinutes: DEFAULT_EXCEPTION_ESCALATION_POLICY.resolveWithinMinutes,
      escalationIntervalMinutes: DEFAULT_EXCEPTION_ESCALATION_POLICY.escalationIntervalMinutes,
      escalationRoles: [...DEFAULT_EXCEPTION_ESCALATION_POLICY.escalationRoles]
    };
  }

  return {
    acknowledgeWithinMinutes: policy.acknowledgeWithinMinutes,
    resolveWithinMinutes: policy.resolveWithinMinutes,
    escalationIntervalMinutes: policy.escalationIntervalMinutes,
    escalationRoles: normalizeEscalationRoles(policy.escalationRoles)
  };
}

function resolveEscalationReason(exception: {
  status: MesExceptionStatus;
  ackDueAt: Date | null;
  resolveDueAt: Date | null;
}, now: Date): { reason: "acknowledgement_overdue" | "resolution_overdue"; dueAt: Date } | null {
  if (exception.status === MesExceptionStatus.open && exception.ackDueAt && exception.ackDueAt <= now) {
    return {
      reason: "acknowledgement_overdue",
      dueAt: exception.ackDueAt
    };
  }

  if (exception.resolveDueAt && exception.resolveDueAt <= now) {
    return {
      reason: "resolution_overdue",
      dueAt: exception.resolveDueAt
    };
  }

  return null;
}

export async function processExceptionEscalations(
  options: ProcessExceptionEscalationsOptions = {}
): Promise<ProcessExceptionEscalationsResult> {
  const now = options.now ?? new Date();
  const limit = Math.max(1, Math.min(options.limit ?? 200, 500));

  const candidates = await prisma.mesException.findMany({
    where: {
      line: options.line,
      status: {
        in: [MesExceptionStatus.open, MesExceptionStatus.acknowledged]
      },
      OR: [
        {
          status: MesExceptionStatus.open,
          ackDueAt: {
            lte: now
          }
        },
        {
          resolveDueAt: {
            lte: now
          }
        }
      ]
    },
    orderBy: [
      { line: "asc" },
      { createdAt: "asc" }
    ],
    take: limit
  });

  if (candidates.length === 0) {
    return {
      scanned: 0,
      escalated: 0,
      events: []
    };
  }

  const lines = Array.from(new Set(candidates.map((item) => item.line)));

  const policies = await prisma.exceptionEscalationPolicy.findMany({
    where: {
      active: true,
      line: {
        in: lines
      }
    }
  });

  const policyByLine = new Map(policies.map((policy) => [policy.line, policy]));
  const events: EscalationEventResult[] = [];

  for (const exception of candidates) {
    const policy = policyByLine.get(exception.line) ?? null;
    const resolved = resolveEscalationReason(exception, now);

    if (!resolved) {
      continue;
    }

    const config = effectivePolicy(policy);
    if (config.escalationRoles.length === 0) {
      continue;
    }

    if (exception.escalationLevel >= config.escalationRoles.length) {
      continue;
    }

    if (exception.lastEscalatedAt) {
      const elapsedMs = now.getTime() - exception.lastEscalatedAt.getTime();
      const minimumDelayMs = config.escalationIntervalMinutes * 60 * 1000;
      if (elapsedMs < minimumDelayMs) {
        continue;
      }
    }

    const nextLevel = exception.escalationLevel + 1;
    const escalatedToRole = config.escalationRoles[nextLevel - 1] ?? config.escalationRoles[config.escalationRoles.length - 1];

    try {
      const event = await prisma.$transaction(async (tx) => {
        const createdEvent = await tx.exceptionEscalationEvent.create({
          data: {
            exceptionId: exception.id,
            policyId: policy?.id,
            line: exception.line,
            reason: resolved.reason,
            escalationLevel: nextLevel,
            escalatedToRole,
            dueAt: resolved.dueAt,
            metadata: {
              exceptionStatus: exception.status,
              ackDueAt: exception.ackDueAt,
              resolveDueAt: exception.resolveDueAt,
              policy: {
                acknowledgeWithinMinutes: config.acknowledgeWithinMinutes,
                resolveWithinMinutes: config.resolveWithinMinutes,
                escalationIntervalMinutes: config.escalationIntervalMinutes,
                escalationRoles: config.escalationRoles
              }
            }
          }
        });

        await tx.mesException.update({
          where: { id: exception.id },
          data: {
            escalationLevel: nextLevel,
            lastEscalatedAt: now
          }
        });

        await createAuditEvent(tx, {
          action: "mes.exception_escalated",
          entityType: "mes_exception",
          entityId: exception.id,
          metadata: {
            eventId: createdEvent.id,
            reason: resolved.reason,
            dueAt: resolved.dueAt,
            escalationLevel: nextLevel,
            escalatedToRole,
            line: exception.line,
            policyId: policy?.id ?? null
          }
        });

        return createdEvent;
      });

      events.push({
        eventId: event.id,
        exceptionId: event.exceptionId,
        line: event.line,
        reason: event.reason as "acknowledgement_overdue" | "resolution_overdue",
        escalationLevel: event.escalationLevel,
        escalatedToRole: event.escalatedToRole
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        continue;
      }
      throw error;
    }
  }

  return {
    scanned: candidates.length,
    escalated: events.length,
    events
  };
}
