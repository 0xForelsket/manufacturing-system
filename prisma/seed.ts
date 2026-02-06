import { InstructionVersionStatus, PrismaClient, WorkerRuntimeStatus } from "@prisma/client";
import { hashSecret } from "../src/auth/secret.js";

const prisma = new PrismaClient();

export async function seedDatabase(): Promise<{
  operatorId: string;
  supervisorId: string;
  plannerId: string;
  outsiderId: string;
  instructionId: string;
  skillId: string;
  workOrderId: string;
  lotId: string;
}> {
  await prisma.userScope.deleteMany();
  await prisma.userPreference.deleteMany();
  await prisma.auditEvent.deleteMany();
  await prisma.eSignature.deleteMany();
  await prisma.workerHeartbeat.deleteMany();
  await prisma.shiftHandoverEntry.deleteMany();
  await prisma.shiftHandover.deleteMany();
  await prisma.shiftHandoverTemplate.deleteMany();
  await prisma.exceptionEscalationEvent.deleteMany();
  await prisma.exceptionEscalationPolicy.deleteMany();
  await prisma.mesPlannerTemplate.deleteMany();
  await prisma.integrationSyncJob.deleteMany();
  await prisma.pmTask.deleteMany();
  await prisma.maintenanceWindow.deleteMany();
  await prisma.mesException.deleteMany();
  await prisma.changeoverRun.deleteMany();
  await prisma.changeoverStandard.deleteMany();
  await prisma.lotConsumption.deleteMany();
  await prisma.materialLot.deleteMany();
  await prisma.qualityCheck.deleteMany();
  await prisma.nonconformance.deleteMany();
  await prisma.downtimeEvent.deleteMany();
  await prisma.productionEvent.deleteMany();
  await prisma.workOrderOperation.deleteMany();
  await prisma.workOrder.deleteMany();
  await prisma.skillAssignment.deleteMany();
  await prisma.skill.deleteMany();
  await prisma.instructionVersion.deleteMany();
  await prisma.workInstruction.deleteMany();
  await prisma.machine.deleteMany();
  await prisma.user.deleteMany();

  const [operatorSecret, supervisorSecret, plannerSecret, outsiderSecret] = await Promise.all([
    hashSecret("1234"),
    hashSecret("9999"),
    hashSecret("5555"),
    hashSecret("2222")
  ]);

  const operator = await prisma.user.create({
    data: {
      email: "operator1@factory.local",
      displayName: "Operator One",
      role: "operator",
      authSecret: operatorSecret
    }
  });

  const supervisor = await prisma.user.create({
    data: {
      email: "supervisor1@factory.local",
      displayName: "Supervisor One",
      role: "supervisor",
      authSecret: supervisorSecret
    }
  });

  const planner = await prisma.user.create({
    data: {
      email: "planner1@factory.local",
      displayName: "Planner One",
      role: "planner",
      authSecret: plannerSecret
    }
  });

  const outsider = await prisma.user.create({
    data: {
      email: "operator2@factory.local",
      displayName: "Operator Two",
      role: "operator",
      authSecret: outsiderSecret
    }
  });

  await prisma.userScope.createMany({
    data: [
      {
        userId: operator.id,
        scopeType: "line",
        scopeValue: "Line A"
      },
      {
        userId: supervisor.id,
        scopeType: "line",
        scopeValue: "Line A"
      },
      {
        userId: planner.id,
        scopeType: "line",
        scopeValue: "Line A"
      },
      {
        userId: outsider.id,
        scopeType: "line",
        scopeValue: "Line B"
      }
    ]
  });

  await prisma.userPreference.createMany({
    data: [
      {
        userId: operator.id,
        line: "Line A",
        namespace: "mes.dashboard.layout",
        payload: {
          showMyWorkFirst: true,
          compactCards: false
        }
      },
      {
        userId: supervisor.id,
        line: "Line A",
        namespace: "mes.exception.saved_filters",
        payload: {
          filters: [
            {
              key: "line_a_open_owned",
              name: "Open and owned",
              criteria: {
                status: "open",
                ownerMode: "me",
                includeSnoozed: false
              }
            }
          ]
        }
      }
    ]
  });

  const machine = await prisma.machine.create({
    data: {
      id: "M-100",
      name: "Filler 1",
      line: "Line A",
      workstation: "WS-10"
    }
  });

  const instruction = await prisma.workInstruction.create({
    data: {
      machineId: machine.id,
      title: "Start-up Checklist"
    }
  });

  await prisma.instructionVersion.create({
    data: {
      workInstructionId: instruction.id,
      version: 2,
      status: InstructionVersionStatus.archived,
      content: {
        steps: [
          { order: 1, text: "Verify machine guard position" },
          { order: 2, text: "Confirm pressure range" }
        ]
      },
      changeSummary: "Legacy baseline before startup verification expansion.",
      approvedById: supervisor.id,
      publishedAt: new Date(Date.now() - 1000 * 60 * 60 * 24)
    }
  });

  await prisma.instructionVersion.create({
    data: {
      workInstructionId: instruction.id,
      version: 3,
      status: InstructionVersionStatus.published,
      content: {
        steps: [
          { order: 1, text: "Verify machine guard position" },
          { order: 2, text: "Confirm pressure range" },
          { order: 3, text: "Run test cycle and verify output" }
        ]
      },
      changeSummary: "Added explicit test-cycle verification step.",
      approvedById: supervisor.id,
      publishedAt: new Date()
    }
  });

  const skill = await prisma.skill.create({
    data: {
      key: "startup_safety_check",
      name: "Startup Safety Check",
      description: "Can perform startup guard/pressure checks independently.",
      line: machine.line,
      createdByUserId: supervisor.id
    }
  });

  await prisma.skillAssignment.create({
    data: {
      skillId: skill.id,
      assigneeUserId: operator.id,
      assignedByUserId: supervisor.id,
      line: machine.line,
      dueAt: new Date(Date.now() + 1000 * 60 * 60 * 24 * 7),
      note: "Complete before next week start."
    }
  });

  const escalationPolicy = await prisma.exceptionEscalationPolicy.create({
    data: {
      line: machine.line,
      acknowledgeWithinMinutes: 30,
      resolveWithinMinutes: 240,
      escalationIntervalMinutes: 30,
      escalationRoles: ["supervisor", "department_manager", "plant_admin"],
      active: true,
      createdByUserId: supervisor.id,
      updatedByUserId: supervisor.id
    }
  });

  await prisma.mesPlannerTemplate.create({
    data: {
      line: machine.line,
      name: "Line A Morning Ramp",
      description: "Default morning ramp setup for filler line.",
      scheduleDefaults: {
        machineId: "M-100",
        priority: 3,
        plannedDurationMinutes: 180,
        schedulerNote: "Morning startup template"
      },
      createdByUserId: supervisor.id,
      updatedByUserId: supervisor.id
    }
  });

  await prisma.shiftHandoverTemplate.create({
    data: {
      line: machine.line,
      name: "Shift A Standard Handover",
      shiftCode: "A",
      durationMinutes: 480,
      summaryTemplate: "Review safety, quality deviations, and unresolved exceptions.",
      entryTemplates: [
        {
          category: "operations",
          priority: "medium",
          title: "Production status checkpoint",
          details: "Capture run-rate and blockers for incoming shift."
        },
        {
          category: "quality",
          priority: "high",
          title: "Quality hold review",
          details: "List open holds or nonconformances requiring carry-forward."
        }
      ],
      createdByUserId: supervisor.id,
      updatedByUserId: supervisor.id
    }
  });

  await prisma.workerHeartbeat.upsert({
    where: {
      workerName: "mes-escalations"
    },
    create: {
      workerName: "mes-escalations",
      status: WorkerRuntimeStatus.stopped,
      intervalSeconds: 60,
      startedAt: new Date(),
      lastHeartbeatAt: new Date(),
      totalCycles: 0,
      totalEscalated: 0
    },
    update: {
      status: WorkerRuntimeStatus.stopped,
      intervalSeconds: 60,
      startedAt: new Date(),
      lastHeartbeatAt: new Date(),
      totalCycles: 0,
      totalEscalated: 0,
      lastSuccessAt: null,
      lastErrorAt: null,
      lastErrorMessage: null,
      lastCycleDurationMs: null,
      lastScanned: null,
      lastEscalated: null
    }
  });

  const workOrder = await prisma.workOrder.create({
    data: {
      line: machine.line,
      machineId: machine.id,
      orderCode: "WO-1001",
      partNumber: "PN-ALPHA-01",
      description: "Line A startup order for alpha part.",
      targetQuantity: 240,
      priority: 4,
      plannedDurationMinutes: 180,
      status: "planned",
      scheduledStartAt: new Date(Date.now() + 1000 * 60 * 30),
      scheduledEndAt: new Date(Date.now() + 1000 * 60 * 210),
      dueAt: new Date(Date.now() + 1000 * 60 * 60 * 6),
      schedulerNote: "Prime line with extra warm-up due to resin lot change.",
      createdByUserId: supervisor.id,
      operations: {
        create: [
          {
            sequence: 10,
            code: "OP-SETUP",
            name: "Setup and first article"
          },
          {
            sequence: 20,
            code: "OP-RUN",
            name: "Production run"
          }
        ]
      }
    }
  });

  const lot = await prisma.materialLot.create({
    data: {
      lotCode: "LOT-A-0001",
      partNumber: "PN-ALPHA-01",
      line: machine.line,
      supplier: "Acme Polymers",
      quantityReceived: 500,
      quantityRemaining: 500,
      receivedByUserId: supervisor.id
    }
  });

  await prisma.mesException.create({
    data: {
      line: machine.line,
      machineId: machine.id,
      workOrderId: workOrder.id,
      type: "schedule",
      severity: "medium",
      title: "Warm-up delay risk",
      description: "Potential startup slip due to extended warm-up cycle.",
      raisedByUserId: supervisor.id,
      ownerUserId: supervisor.id,
      ackDueAt: new Date(Date.now() + escalationPolicy.acknowledgeWithinMinutes * 60 * 1000),
      resolveDueAt: new Date(Date.now() + escalationPolicy.resolveWithinMinutes * 60 * 1000)
    }
  });

  const standard = await prisma.changeoverStandard.create({
    data: {
      line: machine.line,
      machineId: machine.id,
      name: "Filler Product Family Changeover",
      description: "Standard setup when switching product families on filler head.",
      expectedMinutes: 35,
      steps: [
        "Stop line and perform lockout verification",
        "Swap nozzles and sanitize contact parts",
        "Run first article and verify seal + fill level"
      ],
      createdByUserId: supervisor.id
    }
  });

  await prisma.changeoverRun.create({
    data: {
      line: machine.line,
      machineId: machine.id,
      workOrderId: workOrder.id,
      standardId: standard.id,
      status: "planned",
      plannedStartAt: new Date(Date.now() + 1000 * 60 * 20),
      expectedMinutes: 35,
      note: "Planned before alpha startup.",
      createdByUserId: supervisor.id
    }
  });

  return {
    operatorId: operator.id,
    supervisorId: supervisor.id,
    plannerId: planner.id,
    outsiderId: outsider.id,
    instructionId: instruction.id,
    skillId: skill.id,
    workOrderId: workOrder.id,
    lotId: lot.id
  };
}

export async function disconnectSeedClient(): Promise<void> {
  await prisma.$disconnect();
}
