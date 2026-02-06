import { describe, expect, it, beforeEach, afterAll } from "vitest";
import { prisma } from "../src/lib/prisma.js";
import { seedDatabase } from "../prisma/seed.js";
import { processExceptionEscalations } from "../src/services/mes-exception-escalation-service.js";

describe("MES exception escalation engine", () => {
  let exceptionId = "";
  let ackDueAt: Date;

  beforeEach(async () => {
    const seed = await seedDatabase();

    await prisma.exceptionEscalationPolicy.upsert({
      where: {
        line: "Line A"
      },
      create: {
        line: "Line A",
        acknowledgeWithinMinutes: 10,
        resolveWithinMinutes: 90,
        escalationIntervalMinutes: 30,
        escalationRoles: ["supervisor", "department_manager"],
        active: true,
        createdByUserId: seed.supervisorId,
        updatedByUserId: seed.supervisorId
      },
      update: {
        acknowledgeWithinMinutes: 10,
        resolveWithinMinutes: 90,
        escalationIntervalMinutes: 30,
        escalationRoles: ["supervisor", "department_manager"],
        active: true,
        updatedByUserId: seed.supervisorId
      }
    });

    const overdue = await prisma.mesException.create({
      data: {
        line: "Line A",
        machineId: "M-100",
        workOrderId: seed.workOrderId,
        type: "downtime",
        severity: "high",
        title: "Escalation worker test",
        description: "Synthetic overdue exception for escalation tests.",
        status: "open",
        ackDueAt: new Date(Date.now() - 1000 * 60 * 45),
        resolveDueAt: new Date(Date.now() + 1000 * 60 * 45),
        raisedByUserId: seed.supervisorId
      }
    });

    exceptionId = overdue.id;
    ackDueAt = overdue.ackDueAt ?? new Date();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("escalates overdue exceptions and respects interval/level caps", async () => {
    const firstNow = new Date(ackDueAt.getTime() + 5 * 60 * 1000);
    const cycleOne = await processExceptionEscalations({
      line: "Line A",
      now: firstNow
    });

    expect(cycleOne.escalated).toBe(1);
    expect(cycleOne.events[0]?.exceptionId).toBe(exceptionId);
    expect(cycleOne.events[0]?.escalationLevel).toBe(1);

    const noImmediateEscalation = await processExceptionEscalations({
      line: "Line A",
      now: new Date(firstNow.getTime() + 10 * 60 * 1000)
    });

    expect(noImmediateEscalation.escalated).toBe(0);

    const cycleTwo = await processExceptionEscalations({
      line: "Line A",
      now: new Date(firstNow.getTime() + 45 * 60 * 1000)
    });

    expect(cycleTwo.escalated).toBe(1);
    expect(cycleTwo.events[0]?.escalationLevel).toBe(2);

    const levelCapped = await processExceptionEscalations({
      line: "Line A",
      now: new Date(firstNow.getTime() + 90 * 60 * 1000)
    });

    expect(levelCapped.events.some((event) => event.exceptionId === exceptionId)).toBe(false);

    const exception = await prisma.mesException.findUniqueOrThrow({
      where: { id: exceptionId }
    });
    expect(exception.escalationLevel).toBe(2);

    const events = await prisma.exceptionEscalationEvent.findMany({
      where: { exceptionId },
      orderBy: { escalationLevel: "asc" }
    });

    expect(events.map((event) => event.escalationLevel)).toEqual([1, 2]);
  });

  it("does not escalate resolved exceptions", async () => {
    const firstNow = new Date(ackDueAt.getTime() + 5 * 60 * 1000);

    await processExceptionEscalations({
      line: "Line A",
      now: firstNow
    });

    await prisma.mesException.update({
      where: { id: exceptionId },
      data: {
        status: "resolved",
        resolvedAt: new Date(firstNow.getTime() + 5 * 60 * 1000)
      }
    });

    const next = await processExceptionEscalations({
      line: "Line A",
      now: new Date(firstNow.getTime() + 60 * 60 * 1000)
    });

    expect(next.escalated).toBe(0);

    const events = await prisma.exceptionEscalationEvent.findMany({
      where: { exceptionId }
    });
    expect(events).toHaveLength(1);
  });
});
