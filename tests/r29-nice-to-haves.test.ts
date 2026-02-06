import request from "supertest";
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

describe("R29 user nice-to-have API suite", () => {
  let instructionId = "";
  let operatorId = "";
  let operatorAccessToken = "";
  let supervisorAccessToken = "";
  let plannerAccessToken = "";

  beforeEach(async () => {
    const seed = await seedDatabase();
    instructionId = seed.instructionId;
    operatorId = seed.operatorId;

    await resetRateLimitStores();

    operatorAccessToken = (await login("operator1@factory.local", "1234")).accessToken;
    supervisorAccessToken = (await login("supervisor1@factory.local", "9999")).accessToken;
    plannerAccessToken = (await login("planner1@factory.local", "5555")).accessToken;
  });

  afterAll(async () => {
    await closeRateLimitStores();
    await prisma.$disconnect();
  });

  it("supports publish diff, exception QoL, templates, handover print, preferences, and my-work", async () => {
    const published = await request(app)
      .post(`/api/v1/work-instructions/${instructionId}/publish`)
      .set("Authorization", bearer(supervisorAccessToken))
      .send({
        content: {
          steps: [
            { order: 1, text: "Verify setup guards." },
            { order: 2, text: "Capture first part dimensions." }
          ]
        },
        changeSummary: "Added dimensional verification step.",
        dueInDays: 7,
        assignRetraining: true
      })
      .expect(201);

    expect(published.body.changeSummary).toBe("Added dimensional verification step.");
    expect(published.body.diffSummary.changedPaths).toBeGreaterThan(0);

    const versions = await request(app)
      .get(`/api/v1/work-instructions/${instructionId}/versions`)
      .set("Authorization", bearer(operatorAccessToken))
      .expect(200);

    expect(versions.body.items[0].version).toBe(published.body.version);

    const diff = await request(app)
      .get(`/api/v1/work-instructions/${instructionId}/versions/${published.body.version}/diff`)
      .query({ baseVersion: "previous" })
      .set("Authorization", bearer(operatorAccessToken))
      .expect(200);

    expect(diff.body.summary.changedPaths).toBeGreaterThan(0);

    await request(app)
      .put("/api/v1/mes/preferences")
      .set("Authorization", bearer(supervisorAccessToken))
      .send({
        line: "Line A",
        namespace: "mes.exception.saved_filters",
        payload: {
          status: "open",
          includeSnoozed: true,
          sort: "ackDueAt"
        }
      })
      .expect(200);

    const savedPreference = await request(app)
      .get("/api/v1/mes/preferences")
      .query({ line: "Line A", namespace: "mes.exception.saved_filters" })
      .set("Authorization", bearer(supervisorAccessToken))
      .expect(200);

    expect(savedPreference.body.payload.status).toBe("open");

    const exceptionOne = await request(app)
      .post("/api/v1/mes/exceptions")
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        line: "Line A",
        machineId: "M-100",
        type: "quality",
        severity: "high",
        title: "Dimension drift detected",
        description: "Diameter exceeds upper control limit."
      })
      .expect(201);

    const exceptionTwo = await request(app)
      .post("/api/v1/mes/exceptions")
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        line: "Line A",
        machineId: "M-100",
        type: "material",
        severity: "medium",
        title: "Component shortage",
        description: "Line-side bins below reorder point."
      })
      .expect(201);

    const owned = await request(app)
      .patch(`/api/v1/mes/exceptions/${exceptionOne.body.exceptionId}/owner`)
      .set("Authorization", bearer(supervisorAccessToken))
      .send({
        ownerUserId: operatorId
      })
      .expect(200);

    expect(owned.body.ownerUserId).toBe(operatorId);

    const snoozed = await request(app)
      .patch(`/api/v1/mes/exceptions/${exceptionOne.body.exceptionId}/snooze`)
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        toNextShift: true,
        snoozeReason: "Waiting for metrology review."
      })
      .expect(200);

    expect(snoozed.body.snoozedUntil).toBeTruthy();

    const filteredExceptions = await request(app)
      .get("/api/v1/mes/exceptions")
      .set("Authorization", bearer(supervisorAccessToken))
      .query({
        line: "Line A",
        ownerUserId: operatorId,
        includeSnoozed: true,
        search: "dimension",
        sort: "severity"
      })
      .expect(200);

    expect(filteredExceptions.body.items.some((item: { exceptionId: string }) => item.exceptionId === exceptionOne.body.exceptionId)).toBe(true);

    const bulkAck = await request(app)
      .post("/api/v1/mes/exceptions/bulk/acknowledge")
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        line: "Line A",
        exceptionIds: [exceptionOne.body.exceptionId, exceptionTwo.body.exceptionId],
        acknowledgementNote: "Batch acknowledgement"
      })
      .expect(200);

    expect(bulkAck.body.summary.success).toBe(2);

    const bulkResolve = await request(app)
      .post("/api/v1/mes/exceptions/bulk/resolve")
      .set("Authorization", bearer(supervisorAccessToken))
      .send({
        line: "Line A",
        exceptionIds: [exceptionOne.body.exceptionId, exceptionTwo.body.exceptionId],
        resolutionNote: "Resolved after corrective action."
      })
      .expect(200);

    expect(bulkResolve.body.summary.success).toBe(2);

    const templateCreated = await request(app)
      .post("/api/v1/mes/planner/templates")
      .set("Authorization", bearer(plannerAccessToken))
      .send({
        line: "Line A",
        name: `Morning Ramp ${Date.now()}`,
        description: "Default schedule for first shift start-up.",
        scheduleDefaults: {
          machineId: "M-100",
          plannedDurationMinutes: 90,
          priority: 4
        }
      })
      .expect(201);

    expect(templateCreated.body.templateId).toBeTruthy();

    await request(app)
      .get("/api/v1/mes/planner/templates")
      .query({ line: "Line A" })
      .set("Authorization", bearer(plannerAccessToken))
      .expect(200);

    const createdWorkOrder = await request(app)
      .post("/api/v1/mes/work-orders")
      .set("Authorization", bearer(plannerAccessToken))
      .send({
        line: "Line A",
        machineId: "M-100",
        orderCode: `WO-R29-${Date.now()}`,
        partNumber: "PN-R29-01",
        targetQuantity: 80,
        operations: [
          { sequence: 10, code: "OP-SET", name: "Setup", assignedUserId: operatorId },
          { sequence: 20, code: "OP-RUN", name: "Run", assignedUserId: operatorId }
        ]
      })
      .expect(201);

    const bulkDryRun = await request(app)
      .post("/api/v1/mes/dispatch/work-orders/bulk-schedule")
      .set("Authorization", bearer(plannerAccessToken))
      .send({
        line: "Line A",
        dryRun: true,
        items: [
          {
            workOrderId: createdWorkOrder.body.workOrderId,
            machineId: "M-100",
            scheduledStartAt: new Date(Date.now() + 1000 * 60 * 30).toISOString(),
            plannedDurationMinutes: 75,
            priority: 4
          },
          {
            workOrderId: "missing-order"
          }
        ]
      })
      .expect(200);

    expect(bulkDryRun.body.summary.total).toBe(2);
    expect(bulkDryRun.body.summary.success).toBe(1);
    expect(bulkDryRun.body.summary.failed).toBe(1);

    const handoverTemplate = await request(app)
      .post("/api/v1/mes/handovers/templates")
      .set("Authorization", bearer(plannerAccessToken))
      .send({
        line: "Line A",
        name: `Shift B Standard ${Date.now()}`,
        shiftCode: "B",
        durationMinutes: 480,
        summaryTemplate: "Shift summary starter.",
        entryTemplates: [
          {
            category: "operations",
            priority: "medium",
            title: "Review dispatch adherence"
          }
        ]
      })
      .expect(201);

    const handover = await request(app)
      .post("/api/v1/mes/handovers")
      .set("Authorization", bearer(plannerAccessToken))
      .send({
        line: "Line A",
        templateId: handoverTemplate.body.templateId
      })
      .expect(201);

    expect(handover.body.sourceTemplateId).toBe(handoverTemplate.body.templateId);
    expect(handover.body.entryCount).toBeGreaterThanOrEqual(1);

    const printSummary = await request(app)
      .get(`/api/v1/mes/handovers/${handover.body.handoverId}/print-summary`)
      .set("Authorization", bearer(supervisorAccessToken))
      .expect(200);

    expect(printSummary.body.handover.handoverId).toBe(handover.body.handoverId);
    expect(printSummary.body.summary.totalEntries).toBeGreaterThanOrEqual(1);

    const myWork = await request(app)
      .get("/api/v1/mes/my-work")
      .query({ line: "Line A", dueWindowDays: 7 })
      .set("Authorization", bearer(operatorAccessToken))
      .expect(200);

    expect(myWork.body.line).toBe("Line A");
    expect(typeof myWork.body.summary.exceptions).toBe("number");
    expect(Array.isArray(myWork.body.pendingHandovers)).toBe(true);
  });
});
