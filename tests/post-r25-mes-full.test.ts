import request from "supertest";
import { IntegrationSyncStatus, NonconformanceStatus, ProductionEventType, QualityCheckResult } from "@prisma/client";
import { app } from "../src/app.js";
import { prisma } from "../src/lib/prisma.js";
import { seedDatabase } from "../prisma/seed.js";
import { closeRateLimitStores, resetRateLimitStores } from "../src/middleware/rate-limit.js";

interface LoginResponse {
  accessToken: string;
}

function bearer(accessToken: string): string {
  return `Bearer ${accessToken}`;
}

async function login(email: string, secret: string): Promise<LoginResponse> {
  const response = await request(app).post("/api/v1/auth/login").send({ email, secret }).expect(200);
  return { accessToken: response.body.accessToken };
}

describe("R2.5 full MES scope", () => {
  let operatorUserId = "";
  let supervisorUserId = "";
  let workOrderId = "";
  let lotId = "";
  let operatorAccessToken = "";
  let supervisorAccessToken = "";
  let plannerAccessToken = "";
  let outsiderAccessToken = "";

  beforeEach(async () => {
    const seed = await seedDatabase();
    operatorUserId = seed.operatorId;
    supervisorUserId = seed.supervisorId;
    workOrderId = seed.workOrderId;
    lotId = seed.lotId;

    await resetRateLimitStores();

    operatorAccessToken = (await login("operator1@factory.local", "1234")).accessToken;
    supervisorAccessToken = (await login("supervisor1@factory.local", "9999")).accessToken;
    plannerAccessToken = (await login("planner1@factory.local", "5555")).accessToken;
    outsiderAccessToken = (await login("operator2@factory.local", "2222")).accessToken;
  });

  afterAll(async () => {
    await closeRateLimitStores();
    await prisma.$disconnect();
  });

  it("handles execution lifecycle, dispatch board, and signature checkpoint completion", async () => {
    const created = await request(app)
      .post("/api/v1/mes/work-orders")
      .set("Authorization", bearer(supervisorAccessToken))
      .send({
        line: "Line A",
        machineId: "M-100",
        orderCode: `WO-NEW-${Date.now()}`,
        partNumber: "PN-BETA-07",
        targetQuantity: 120,
        operations: [
          { sequence: 10, code: "OP-SET", name: "Setup", assignedUserId: operatorUserId },
          { sequence: 20, code: "OP-RUN", name: "Run", assignedUserId: operatorUserId }
        ]
      })
      .expect(201);

    const newWorkOrderId = created.body.workOrderId as string;
    expect(created.body.operations).toHaveLength(2);

    await request(app)
      .get("/api/v1/mes/work-orders")
      .set("Authorization", bearer(supervisorAccessToken))
      .query({ line: "Line A" })
      .expect(200);

    await request(app)
      .patch(`/api/v1/mes/work-orders/${newWorkOrderId}/status`)
      .set("Authorization", bearer(operatorAccessToken))
      .send({ status: "in_progress" })
      .expect(200);

    const operationId = created.body.operations[0].operationId as string;

    await request(app)
      .patch(`/api/v1/mes/work-orders/${newWorkOrderId}/operations/${operationId}`)
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        status: "completed"
      })
      .expect(200);

    await request(app)
      .post(`/api/v1/mes/work-orders/${newWorkOrderId}/events`)
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        type: ProductionEventType.good_count,
        quantity: 88
      })
      .expect(201);

    await request(app)
      .post(`/api/v1/mes/work-orders/${newWorkOrderId}/events`)
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        type: ProductionEventType.scrap_count,
        quantity: 4
      })
      .expect(201);

    const dispatchBoard = await request(app)
      .get("/api/v1/mes/dispatch/board")
      .set("Authorization", bearer(supervisorAccessToken))
      .query({ line: "Line A" })
      .expect(200);

    expect(dispatchBoard.body.items.some((item: { workOrderId: string }) => item.workOrderId === newWorkOrderId)).toBe(true);

    const completed = await request(app)
      .patch(`/api/v1/mes/work-orders/${newWorkOrderId}/status`)
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        status: "completed",
        credential: "1234",
        method: "pin",
        deviceId: "mes-test-terminal"
      })
      .expect(200);

    expect(completed.body.status).toBe("completed");
    expect(completed.body.producedQuantity).toBe(88);
    expect(completed.body.scrapQuantity).toBe(4);

    await request(app)
      .get("/api/v1/mes/work-orders")
      .set("Authorization", bearer(outsiderAccessToken))
      .query({ line: "Line A" })
      .expect(403);
  });

  it("allows planner to create and schedule work orders but blocks execution actions", async () => {
    const created = await request(app)
      .post("/api/v1/mes/work-orders")
      .set("Authorization", bearer(plannerAccessToken))
      .send({
        line: "Line A",
        machineId: "M-100",
        orderCode: `WO-PLAN-${Date.now()}`,
        partNumber: "PN-PLAN-01",
        targetQuantity: 90,
        operations: [
          { sequence: 10, code: "OP-SET", name: "Setup", assignedUserId: operatorUserId },
          { sequence: 20, code: "OP-RUN", name: "Run", assignedUserId: operatorUserId }
        ]
      })
      .expect(201);

    const createdWorkOrderId = created.body.workOrderId as string;

    await request(app)
      .patch(`/api/v1/mes/dispatch/work-orders/${createdWorkOrderId}/schedule`)
      .set("Authorization", bearer(plannerAccessToken))
      .send({
        scheduledStartAt: new Date(Date.now() + 1000 * 60 * 45).toISOString()
      })
      .expect(200);

    await request(app)
      .patch(`/api/v1/mes/work-orders/${createdWorkOrderId}/status`)
      .set("Authorization", bearer(plannerAccessToken))
      .send({
        status: "in_progress"
      })
      .expect(403);

    const nonconformance = await request(app)
      .post("/api/v1/mes/nonconformances")
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        line: "Line A",
        machineId: "M-100",
        workOrderId: createdWorkOrderId,
        lotId,
        category: "setup",
        severity: "medium",
        description: "Planner role permission test."
      })
      .expect(201);

    await request(app)
      .patch(`/api/v1/mes/nonconformances/${nonconformance.body.nonconformanceId}/status`)
      .set("Authorization", bearer(plannerAccessToken))
      .send({
        status: NonconformanceStatus.contained,
        disposition: "Planning role cannot disposition."
      })
      .expect(403);

    await request(app)
      .patch(`/api/v1/mes/work-orders/${createdWorkOrderId}/status`)
      .set("Authorization", bearer(operatorAccessToken))
      .send({ status: "in_progress" })
      .expect(200);
  });

  it("supports advanced scheduling metadata and conflict visibility on dispatch board", async () => {
    const firstScheduleStart = new Date(Date.now() + 1000 * 60 * 60 * 12);
    const secondScheduleStart = new Date(Date.now() + 1000 * 60 * 60 * 12 + 1000 * 60 * 30);

    const first = await request(app)
      .post("/api/v1/mes/work-orders")
      .set("Authorization", bearer(plannerAccessToken))
      .send({
        line: "Line A",
        machineId: "M-100",
        orderCode: `WO-SCHED-1-${Date.now()}`,
        partNumber: "PN-SCHED-01",
        targetQuantity: 120,
        priority: 5,
        plannedDurationMinutes: 120,
        scheduledStartAt: firstScheduleStart.toISOString(),
        dueAt: new Date(firstScheduleStart.getTime() + 1000 * 60 * 180).toISOString(),
        schedulerNote: "Requires setup tooling A.",
        operations: [
          { sequence: 10, code: "OP-SET", name: "Setup", assignedUserId: operatorUserId },
          { sequence: 20, code: "OP-RUN", name: "Run", assignedUserId: operatorUserId }
        ]
      })
      .expect(201);

    const second = await request(app)
      .post("/api/v1/mes/work-orders")
      .set("Authorization", bearer(plannerAccessToken))
      .send({
        line: "Line A",
        machineId: "M-100",
        orderCode: `WO-SCHED-2-${Date.now()}`,
        partNumber: "PN-SCHED-02",
        targetQuantity: 90,
        priority: 2,
        plannedDurationMinutes: 90,
        scheduledStartAt: secondScheduleStart.toISOString(),
        dueAt: new Date(secondScheduleStart.getTime() + 1000 * 60 * 180).toISOString(),
        operations: [
          { sequence: 10, code: "OP-SET", name: "Setup", assignedUserId: operatorUserId },
          { sequence: 20, code: "OP-RUN", name: "Run", assignedUserId: operatorUserId }
        ]
      })
      .expect(201);

    const board = await request(app)
      .get("/api/v1/mes/dispatch/board")
      .set("Authorization", bearer(supervisorAccessToken))
      .query({ line: "Line A" })
      .expect(200);

    const firstBoardItem = board.body.items.find((item: { workOrderId: string }) => item.workOrderId === first.body.workOrderId);
    const secondBoardItem = board.body.items.find((item: { workOrderId: string }) => item.workOrderId === second.body.workOrderId);

    expect(firstBoardItem).toBeDefined();
    expect(secondBoardItem).toBeDefined();
    expect(firstBoardItem.priority).toBe(5);
    expect(firstBoardItem.plannedDurationMinutes).toBe(120);
    expect(firstBoardItem.scheduledEndAt).toBeTruthy();
    expect(firstBoardItem.dueAt).toBeTruthy();
    expect(firstBoardItem.conflictWorkOrderIds).toContain(second.body.workOrderId);
    expect(secondBoardItem.conflictWorkOrderIds).toContain(first.body.workOrderId);
    expect(board.body.summary.conflicted).toBeGreaterThanOrEqual(2);

    const scheduled = await request(app)
      .patch(`/api/v1/mes/dispatch/work-orders/${second.body.workOrderId}/schedule`)
      .set("Authorization", bearer(plannerAccessToken))
      .send({
        plannedDurationMinutes: 75,
        priority: 4,
        dueAt: null,
        schedulerNote: "Moved after changeover."
      })
      .expect(200);

    expect(scheduled.body.priority).toBe(4);
    expect(scheduled.body.plannedDurationMinutes).toBe(75);
    expect(scheduled.body.dueAt).toBeNull();
    expect(scheduled.body.schedulerNote).toBe("Moved after changeover.");
  });

  it("blocks planning against maintenance windows and PM lockouts", async () => {
    const createdWorkOrder = await request(app)
      .post("/api/v1/mes/work-orders")
      .set("Authorization", bearer(plannerAccessToken))
      .send({
        line: "Line A",
        machineId: "M-100",
        orderCode: `WO-BLOCK-${Date.now()}`,
        partNumber: "PN-BLOCK-01",
        targetQuantity: 140,
        plannedDurationMinutes: 90,
        operations: [
          { sequence: 10, code: "OP-SET", name: "Setup", assignedUserId: operatorUserId },
          { sequence: 20, code: "OP-RUN", name: "Run", assignedUserId: operatorUserId }
        ]
      })
      .expect(201);

    const windowStart = new Date(Date.now() + 1000 * 60 * 60 * 6);
    const windowEnd = new Date(windowStart.getTime() + 1000 * 60 * 60);

    const maintenanceWindow = await request(app)
      .post("/api/v1/mes/maintenance-windows")
      .set("Authorization", bearer(plannerAccessToken))
      .send({
        line: "Line A",
        machineId: "M-100",
        title: "Weekly lubrication",
        reason: "Planned PM stop for lubrication.",
        startsAt: windowStart.toISOString(),
        endsAt: windowEnd.toISOString()
      })
      .expect(201);

    const blockedByWindow = await request(app)
      .patch(`/api/v1/mes/dispatch/work-orders/${createdWorkOrder.body.workOrderId}/schedule`)
      .set("Authorization", bearer(plannerAccessToken))
      .send({
        machineId: "M-100",
        plannedDurationMinutes: 90,
        scheduledStartAt: new Date(windowStart.getTime() + 1000 * 60 * 10).toISOString()
      })
      .expect(409);

    expect(blockedByWindow.body.error.code).toBe("MAINTENANCE_WINDOW_CONFLICT");

    await request(app)
      .patch(`/api/v1/mes/maintenance-windows/${maintenanceWindow.body.windowId}/status`)
      .set("Authorization", bearer(plannerAccessToken))
      .send({
        status: "completed",
        closureNote: "Window closed after PM completion."
      })
      .expect(200);

    await request(app)
      .post("/api/v1/mes/pm-tasks")
      .set("Authorization", bearer(plannerAccessToken))
      .send({
        line: "Line A",
        machineId: "M-100",
        title: "Planner cannot open PM lockout",
        lockPlanning: true
      })
      .expect(403);

    const pmTask = await request(app)
      .post("/api/v1/mes/pm-tasks")
      .set("Authorization", bearer(supervisorAccessToken))
      .send({
        line: "Line A",
        machineId: "M-100",
        title: "Seal actuator inspection",
        description: "Required inspection before production restart.",
        lockPlanning: true
      })
      .expect(201);

    const blockedByPm = await request(app)
      .patch(`/api/v1/mes/dispatch/work-orders/${createdWorkOrder.body.workOrderId}/schedule`)
      .set("Authorization", bearer(plannerAccessToken))
      .send({
        machineId: "M-100",
        plannedDurationMinutes: 90,
        scheduledStartAt: new Date(windowEnd.getTime() + 1000 * 60 * 15).toISOString()
      })
      .expect(409);

    expect(blockedByPm.body.error.code).toBe("PM_LOCKOUT_ACTIVE");

    await request(app)
      .patch(`/api/v1/mes/pm-tasks/${pmTask.body.taskId}/status`)
      .set("Authorization", bearer(supervisorAccessToken))
      .send({
        status: "resolved",
        resolutionNote: "Actuator inspection completed and signed off."
      })
      .expect(200);

    const scheduled = await request(app)
      .patch(`/api/v1/mes/dispatch/work-orders/${createdWorkOrder.body.workOrderId}/schedule`)
      .set("Authorization", bearer(plannerAccessToken))
      .send({
        machineId: "M-100",
        plannedDurationMinutes: 90,
        scheduledStartAt: new Date(windowEnd.getTime() + 1000 * 60 * 30).toISOString(),
        dueAt: new Date(windowEnd.getTime() + 1000 * 60 * 240).toISOString(),
        schedulerNote: "Planned after PM lockout resolved."
      })
      .expect(200);

    expect(scheduled.body.schedulerNote).toContain("after PM lockout");

    const board = await request(app)
      .get("/api/v1/mes/dispatch/board")
      .set("Authorization", bearer(supervisorAccessToken))
      .query({ line: "Line A" })
      .expect(200);

    expect(board.body.summary.maintenanceWindows).toBeGreaterThanOrEqual(0);
    expect(board.body.summary.pmLockouts).toBeGreaterThanOrEqual(0);

    const boardItem = board.body.items.find(
      (item: { workOrderId: string }) => item.workOrderId === createdWorkOrder.body.workOrderId
    );
    expect(boardItem).toBeDefined();
    expect(boardItem.isPlanningLocked).toBe(false);
  });

  it("supports exception create, acknowledge, resolve, and role guardrails", async () => {
    const baselineBoard = await request(app)
      .get("/api/v1/mes/dispatch/board")
      .set("Authorization", bearer(supervisorAccessToken))
      .query({ line: "Line A" })
      .expect(200);
    const baselineOpenExceptions = baselineBoard.body.summary.openExceptions as number;

    await request(app)
      .post("/api/v1/mes/exceptions")
      .set("Authorization", bearer(plannerAccessToken))
      .send({
        line: "Line A",
        type: "schedule",
        severity: "high",
        title: "Planner should not create"
      })
      .expect(403);

    const created = await request(app)
      .post("/api/v1/mes/exceptions")
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        line: "Line A",
        machineId: "M-100",
        workOrderId,
        type: "quality",
        severity: "high",
        title: "Seal drift needs immediate review",
        description: "Gauge dropped below lower control limit."
      })
      .expect(201);

    const afterCreateBoard = await request(app)
      .get("/api/v1/mes/dispatch/board")
      .set("Authorization", bearer(supervisorAccessToken))
      .query({ line: "Line A" })
      .expect(200);
    expect(afterCreateBoard.body.summary.openExceptions).toBe(baselineOpenExceptions + 1);

    const acknowledged = await request(app)
      .patch(`/api/v1/mes/exceptions/${created.body.exceptionId}/acknowledge`)
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        acknowledgementNote: "Line lead acknowledged and containment started."
      })
      .expect(200);

    expect(acknowledged.body.status).toBe("acknowledged");
    expect(acknowledged.body.acknowledgementNote).toBe("Line lead acknowledged and containment started.");

    await request(app)
      .patch(`/api/v1/mes/exceptions/${created.body.exceptionId}/resolve`)
      .set("Authorization", bearer(plannerAccessToken))
      .send({
        resolutionNote: "Planner should not resolve."
      })
      .expect(403);

    const resolved = await request(app)
      .patch(`/api/v1/mes/exceptions/${created.body.exceptionId}/resolve`)
      .set("Authorization", bearer(supervisorAccessToken))
      .send({
        resolutionNote: "Process adjusted and quality window restored."
      })
      .expect(200);

    expect(resolved.body.status).toBe("resolved");
    expect(resolved.body.resolutionNote).toBe("Process adjusted and quality window restored.");

    const resolvedList = await request(app)
      .get("/api/v1/mes/exceptions")
      .set("Authorization", bearer(supervisorAccessToken))
      .query({
        line: "Line A",
        status: "resolved"
      })
      .expect(200);

    expect(
      resolvedList.body.items.some((item: { exceptionId: string }) => item.exceptionId === created.body.exceptionId)
    ).toBe(true);

    const afterResolveBoard = await request(app)
      .get("/api/v1/mes/dispatch/board")
      .set("Authorization", bearer(supervisorAccessToken))
      .query({ line: "Line A" })
      .expect(200);
    expect(afterResolveBoard.body.summary.openExceptions).toBe(baselineOpenExceptions);
  });

  it("supports planner grid scheduling operations and setup-loss tracking for changeovers", async () => {
    const standard = await request(app)
      .post("/api/v1/mes/changeover-standards")
      .set("Authorization", bearer(plannerAccessToken))
      .send({
        line: "Line A",
        machineId: "M-100",
        name: "Bottle size swap",
        description: "Swap guides and verify seal.",
        expectedMinutes: 35,
        steps: ["Stop and lock line", "Swap guides", "Run first article"]
      })
      .expect(201);

    const createdWorkOrder = await request(app)
      .post("/api/v1/mes/work-orders")
      .set("Authorization", bearer(plannerAccessToken))
      .send({
        line: "Line A",
        machineId: "M-100",
        orderCode: `WO-PLAN-GRID-${Date.now()}`,
        partNumber: "PN-GRID-01",
        targetQuantity: 180,
        priority: 4,
        plannedDurationMinutes: 150,
        operations: [
          { sequence: 10, code: "OP-SET", name: "Setup", assignedUserId: operatorUserId },
          { sequence: 20, code: "OP-RUN", name: "Run", assignedUserId: operatorUserId }
        ]
      })
      .expect(201);

    const rescheduled = await request(app)
      .patch(`/api/v1/mes/dispatch/work-orders/${createdWorkOrder.body.workOrderId}/schedule`)
      .set("Authorization", bearer(plannerAccessToken))
      .send({
        machineId: "M-100",
        scheduledStartAt: new Date(Date.now() + 1000 * 60 * 60 * 4).toISOString(),
        dueAt: new Date(Date.now() + 1000 * 60 * 60 * 8).toISOString(),
        plannedDurationMinutes: 150,
        priority: 5,
        schedulerNote: "Sequenced after sanitation and before family B run."
      })
      .expect(200);

    expect(rescheduled.body.priority).toBe(5);
    expect(rescheduled.body.scheduledEndAt).toBeTruthy();
    expect(rescheduled.body.schedulerNote).toContain("Sequenced");

    const plannedRun = await request(app)
      .post("/api/v1/mes/changeover-runs")
      .set("Authorization", bearer(plannerAccessToken))
      .send({
        line: "Line A",
        machineId: "M-100",
        workOrderId: createdWorkOrder.body.workOrderId,
        standardId: standard.body.standardId,
        plannedStartAt: new Date(Date.now() + 1000 * 60 * 60 * 3.5).toISOString(),
        note: "Planned from time-grid changeover lane."
      })
      .expect(201);

    await request(app)
      .patch(`/api/v1/mes/changeover-runs/${plannedRun.body.runId}/start`)
      .set("Authorization", bearer(plannerAccessToken))
      .send({})
      .expect(403);

    const started = await request(app)
      .patch(`/api/v1/mes/changeover-runs/${plannedRun.body.runId}/start`)
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        startedAt: new Date(Date.now() - 1000 * 60 * 50).toISOString(),
        note: "Started by line operator."
      })
      .expect(200);

    expect(started.body.status).toBe("in_progress");

    const completed = await request(app)
      .patch(`/api/v1/mes/changeover-runs/${plannedRun.body.runId}/complete`)
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        endedAt: new Date().toISOString(),
        note: "Completed after adjustment verification."
      })
      .expect(200);

    expect(completed.body.status).toBe("completed");
    expect(completed.body.actualMinutes).toBeGreaterThanOrEqual(50);
    expect(completed.body.setupLossMinutes).toBeGreaterThanOrEqual(15);

    const runs = await request(app)
      .get("/api/v1/mes/changeover-runs")
      .set("Authorization", bearer(supervisorAccessToken))
      .query({ line: "Line A" })
      .expect(200);

    expect(runs.body.items.some((item: { runId: string }) => item.runId === plannedRun.body.runId)).toBe(true);
    expect(runs.body.summary.completed).toBeGreaterThanOrEqual(1);
    expect(runs.body.summary.positiveSetupLossMinutes).toBeGreaterThanOrEqual(15);
  });

  it("handles downtime, oee summary, quality checks, and nonconformance resolution", async () => {
    const startedAt = new Date(Date.now() - 1000 * 60 * 25).toISOString();

    const downtime = await request(app)
      .post("/api/v1/mes/downtime-events")
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        line: "Line A",
        machineId: "M-100",
        workOrderId,
        reasonCode: "jam",
        startedAt
      })
      .expect(201);

    await request(app)
      .patch(`/api/v1/mes/downtime-events/${downtime.body.eventId}/close`)
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        endedAt: new Date().toISOString(),
        comment: "Cleared jam and resumed flow."
      })
      .expect(200);

    await request(app)
      .post(`/api/v1/mes/work-orders/${workOrderId}/events`)
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        type: ProductionEventType.good_count,
        quantity: 45
      })
      .expect(201);

    await request(app)
      .post(`/api/v1/mes/work-orders/${workOrderId}/events`)
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        type: ProductionEventType.scrap_count,
        quantity: 5
      })
      .expect(201);

    await request(app)
      .post("/api/v1/mes/quality-checks")
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        line: "Line A",
        machineId: "M-100",
        workOrderId,
        checkpoint: "Seal pressure",
        result: QualityCheckResult.fail,
        measuredValue: 58.3,
        measuredUnit: "psi",
        note: "Below expected range."
      })
      .expect(201);

    const createdNc = await request(app)
      .post("/api/v1/mes/nonconformances")
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        line: "Line A",
        machineId: "M-100",
        workOrderId,
        lotId,
        category: "seal",
        severity: "high",
        description: "Seal variance observed after restart."
      })
      .expect(201);

    const nonconformanceId = createdNc.body.nonconformanceId as string;

    await request(app)
      .patch(`/api/v1/mes/nonconformances/${nonconformanceId}/status`)
      .set("Authorization", bearer(supervisorAccessToken))
      .send({
        status: NonconformanceStatus.contained,
        disposition: "Containment in place."
      })
      .expect(200);

    const closedNc = await request(app)
      .patch(`/api/v1/mes/nonconformances/${nonconformanceId}/status`)
      .set("Authorization", bearer(supervisorAccessToken))
      .send({
        status: NonconformanceStatus.closed,
        disposition: "Resolved and released."
      })
      .expect(200);

    expect(closedNc.body.status).toBe("closed");
    expect(closedNc.body.resolvedBy.id).toBe(supervisorUserId);

    const oee = await request(app)
      .get("/api/v1/mes/oee/summary")
      .set("Authorization", bearer(supervisorAccessToken))
      .query({
        line: "Line A",
        machineId: "M-100",
        windowMinutes: 120
      })
      .expect(200);

    expect(oee.body.percentages.oee).toBeGreaterThanOrEqual(0);
    expect(oee.body.counts.good).toBeGreaterThanOrEqual(45);
    expect(oee.body.downtime.events).toBeGreaterThanOrEqual(1);

    const nonconformances = await request(app)
      .get("/api/v1/mes/nonconformances")
      .set("Authorization", bearer(supervisorAccessToken))
      .query({
        line: "Line A",
        status: "closed"
      })
      .expect(200);

    expect(nonconformances.body.items.some((item: { nonconformanceId: string }) => item.nonconformanceId === nonconformanceId)).toBe(true);
  });

  it("handles material traceability and genealogy lookups", async () => {
    const lot = await request(app)
      .post("/api/v1/mes/material-lots")
      .set("Authorization", bearer(supervisorAccessToken))
      .send({
        line: "Line A",
        lotCode: `LOT-TRACE-${Date.now()}`,
        partNumber: "PN-TRACE-01",
        quantityReceived: 300,
        supplier: "Trace Supplier"
      })
      .expect(201);

    const lotIdForTrace = lot.body.lotId as string;

    const consumption = await request(app)
      .post(`/api/v1/mes/work-orders/${workOrderId}/lot-consumptions`)
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        lotId: lotIdForTrace,
        quantity: 120
      })
      .expect(201);

    expect(consumption.body.lot.id).toBe(lotIdForTrace);

    await request(app)
      .post("/api/v1/mes/nonconformances")
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        line: "Line A",
        workOrderId,
        lotId: lotIdForTrace,
        category: "material",
        severity: "medium",
        description: "Lot segregation required."
      })
      .expect(201);

    const genealogy = await request(app)
      .get(`/api/v1/mes/work-orders/${workOrderId}/genealogy`)
      .set("Authorization", bearer(supervisorAccessToken))
      .expect(200);

    expect(genealogy.body.workOrder.workOrderId).toBe(workOrderId);
    expect(genealogy.body.lots.some((item: { lot: { id: string } }) => item.lot.id === lotIdForTrace)).toBe(true);
    expect(genealogy.body.nonconformances.length).toBeGreaterThanOrEqual(1);
  });

  it("applies escalation policy settings and exposes escalation APIs", async () => {
    const policy = await request(app)
      .put("/api/v1/mes/exception-escalation-policy")
      .set("Authorization", bearer(supervisorAccessToken))
      .send({
        line: "Line A",
        acknowledgeWithinMinutes: 5,
        resolveWithinMinutes: 45,
        escalationIntervalMinutes: 10,
        escalationRoles: ["supervisor", "department_manager", "plant_admin"],
        active: true
      })
      .expect(200);

    expect(policy.body.line).toBe("Line A");
    expect(policy.body.acknowledgeWithinMinutes).toBe(5);
    expect(policy.body.resolveWithinMinutes).toBe(45);
    expect(policy.body.escalationRoles).toEqual(["supervisor", "department_manager", "plant_admin"]);

    await request(app)
      .put("/api/v1/mes/exception-escalation-policy")
      .set("Authorization", bearer(plannerAccessToken))
      .send({
        line: "Line A",
        acknowledgeWithinMinutes: 10,
        resolveWithinMinutes: 60,
        escalationIntervalMinutes: 15,
        escalationRoles: ["supervisor"],
        active: true
      })
      .expect(403);

    const created = await request(app)
      .post("/api/v1/mes/exceptions")
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        line: "Line A",
        machineId: "M-100",
        type: "quality",
        severity: "high",
        title: "Escalation policy SLA test",
        description: "Validate ack/resolve deadlines are populated from policy."
      })
      .expect(201);

    expect(created.body.ackDueAt).toBeTruthy();
    expect(created.body.resolveDueAt).toBeTruthy();
    expect(created.body.escalationLevel).toBe(0);

    const listedPolicy = await request(app)
      .get("/api/v1/mes/exception-escalation-policy")
      .set("Authorization", bearer(supervisorAccessToken))
      .query({ line: "Line A" })
      .expect(200);

    expect(listedPolicy.body.policyId).toBe(policy.body.policyId);

    const escalations = await request(app)
      .get("/api/v1/mes/exceptions/escalations")
      .set("Authorization", bearer(supervisorAccessToken))
      .query({ line: "Line A", limit: 25 })
      .expect(200);

    expect(Array.isArray(escalations.body.items)).toBe(true);
  });

  it("supports handover draft flow and auto carries unresolved exceptions on signoff", async () => {
    const now = Date.now();
    const startedAt = new Date(now - 1000 * 60 * 60).toISOString();
    const endedAt = new Date(now + 1000 * 60 * 60 * 7).toISOString();

    const created = await request(app)
      .post("/api/v1/mes/handovers")
      .set("Authorization", bearer(plannerAccessToken))
      .send({
        line: "Line A",
        shiftCode: "A",
        startedAt,
        endedAt,
        summary: "Shift A baseline draft."
      })
      .expect(201);

    const handoverId = created.body.handoverId as string;

    await request(app)
      .post(`/api/v1/mes/handovers/${handoverId}/entries`)
      .set("Authorization", bearer(plannerAccessToken))
      .send({
        category: "operations",
        priority: "medium",
        title: "Startup observations",
        details: "Line is stable after first hour."
      })
      .expect(201);

    const unresolved = await request(app)
      .post("/api/v1/mes/exceptions")
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        line: "Line A",
        machineId: "M-100",
        workOrderId,
        type: "downtime",
        severity: "critical",
        title: "Carry-forward test exception",
        description: "Must appear in handover on signoff."
      })
      .expect(201);

    await request(app)
      .post(`/api/v1/mes/handovers/${handoverId}/signoff`)
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        summary: "Operator should not be allowed to signoff."
      })
      .expect(403);

    const signedOff = await request(app)
      .post(`/api/v1/mes/handovers/${handoverId}/signoff`)
      .set("Authorization", bearer(supervisorAccessToken))
      .send({
        summary: "Shift A completed with pending exception carry-forward."
      })
      .expect(200);

    expect(signedOff.body.status).toBe("signed_off");
    expect(
      signedOff.body.entries.some(
        (entry: { exceptionId: string | null; carriedForward: boolean }) =>
          entry.exceptionId === unresolved.body.exceptionId && entry.carriedForward
      )
    ).toBe(true);

    const current = await request(app)
      .get("/api/v1/mes/handovers/current")
      .set("Authorization", bearer(supervisorAccessToken))
      .query({ line: "Line A" })
      .expect(200);

    expect(current.body.handover?.handoverId).toBe(handoverId);

    await request(app)
      .post(`/api/v1/mes/handovers/${handoverId}/entries`)
      .set("Authorization", bearer(plannerAccessToken))
      .send({
        category: "operations",
        priority: "low",
        title: "Should fail after signoff"
      })
      .expect(409);
  });

  it("handles integration queueing, reconciliation, and retry workflows", async () => {
    const queued = await request(app)
      .post("/api/v1/mes/integration-sync")
      .set("Authorization", bearer(supervisorAccessToken))
      .send({
        line: "Line A",
        system: "erp",
        direction: "outbound",
        entityType: "work_order",
        entityId: workOrderId,
        workOrderId,
        payload: {
          orderCode: "WO-1001",
          plannedQty: 240
        }
      })
      .expect(201);

    const jobId = queued.body.jobId as string;

    const listed = await request(app)
      .get("/api/v1/mes/integration-sync")
      .set("Authorization", bearer(supervisorAccessToken))
      .query({
        line: "Line A",
        system: "erp"
      })
      .expect(200);

    expect(listed.body.items.some((item: { jobId: string }) => item.jobId === jobId)).toBe(true);

    await prisma.integrationSyncJob.update({
      where: { id: jobId },
      data: {
        status: IntegrationSyncStatus.failed,
        lastError: "Timeout from ERP API"
      }
    });

    const reconciliation = await request(app)
      .get("/api/v1/mes/integration-sync/reconciliation")
      .set("Authorization", bearer(supervisorAccessToken))
      .query({
        line: "Line A",
        system: "erp",
        windowMinutes: 240
      })
      .expect(200);

    expect(reconciliation.body.summary.failed).toBeGreaterThanOrEqual(1);
    expect(reconciliation.body.failedJobs.some((item: { jobId: string }) => item.jobId === jobId)).toBe(true);

    const retried = await request(app)
      .patch(`/api/v1/mes/integration-sync/${jobId}/retry`)
      .set("Authorization", bearer(supervisorAccessToken))
      .expect(200);

    expect(retried.body.status).toBe("queued");
    expect(retried.body.attemptCount).toBeGreaterThanOrEqual(1);
  });
});
