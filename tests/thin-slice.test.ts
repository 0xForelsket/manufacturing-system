import request from "supertest";
import { IssuePriority } from "@prisma/client";
import { app } from "../src/app.js";
import { prisma } from "../src/lib/prisma.js";
import { seedDatabase } from "../prisma/seed.js";
import {
  clearInMemoryNotificationJobs,
  getInMemoryNotificationJobs
} from "../src/services/notification-queue.js";
import { env } from "../src/config.js";
import { closeRateLimitStores, resetRateLimitStores } from "../src/middleware/rate-limit.js";

interface LoginResponse {
  accessToken: string;
  refreshToken: string;
  sessionId: string;
}

function bearer(accessToken: string): string {
  return `Bearer ${accessToken}`;
}

async function login(email: string, secret: string): Promise<LoginResponse> {
  const response = await request(app).post("/api/v1/auth/login").send({ email, secret }).expect(200);

  return {
    accessToken: response.body.accessToken,
    refreshToken: response.body.refreshToken,
    sessionId: response.body.sessionId
  };
}

describe("R1 thin slice with hardened auth and scoped RBAC", () => {
  let instructionId = "";
  let formTemplateId = "";
  let operatorUserId = "";
  let supervisorUserId = "";
  let outsiderUserId = "";
  let operatorAccessToken = "";
  let operatorRefreshToken = "";
  let supervisorAccessToken = "";
  let outsiderAccessToken = "";

  beforeEach(async () => {
    const seed = await seedDatabase();
    instructionId = seed.instructionId;
    formTemplateId = seed.formTemplateId;
    operatorUserId = seed.operatorId;
    supervisorUserId = seed.supervisorId;
    outsiderUserId = seed.outsiderId;

    await resetRateLimitStores();
    clearInMemoryNotificationJobs();

    const operator = await login("operator1@factory.local", "1234");
    operatorAccessToken = operator.accessToken;
    operatorRefreshToken = operator.refreshToken;

    const supervisor = await login("supervisor1@factory.local", "9999");
    supervisorAccessToken = supervisor.accessToken;

    const outsider = await login("operator2@factory.local", "2222");
    outsiderAccessToken = outsider.accessToken;
  });

  afterAll(async () => {
    await closeRateLimitStores();
    await prisma.$disconnect();
  });

  it("issues tokens via login endpoint", async () => {
    const response = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "operator1@factory.local", secret: "1234" })
      .expect(200);

    expect(response.body.tokenType).toBe("Bearer");
    expect(response.body.accessToken).toBeTruthy();
    expect(response.body.refreshToken).toBeTruthy();
    expect(response.body.user.permissions).toContain("mes:execute");
  });

  it("locks account after repeated failed login attempts", async () => {
    for (let i = 0; i < env.AUTH_LOGIN_MAX_ATTEMPTS; i += 1) {
      await request(app)
        .post("/api/v1/auth/login")
        .send({ email: "operator1@factory.local", secret: "wrong-secret" })
        .expect(401);
    }

    const lockedResponse = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "operator1@factory.local", secret: "1234" })
      .expect(423);

    expect(lockedResponse.body.error.code).toBe("ACCOUNT_LOCKED");
  });

  it("rate limits repeated login attempts", async () => {
    for (let i = 0; i < env.LOGIN_RATE_LIMIT_MAX; i += 1) {
      await request(app)
        .post("/api/v1/auth/login")
        .send({ email: "attacker@factory.local", secret: "bad" })
        .expect(401);
    }

    const rateLimited = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "attacker@factory.local", secret: "bad" })
      .expect(429);

    expect(rateLimited.body.error.code).toBe("RATE_LIMITED");
  });

  it("rejects requests with missing auth header", async () => {
    await request(app).get("/api/v1/scan/machine/M-100").expect(401);
  });

  it("resolves scan context for an in-scope user", async () => {
    const response = await request(app)
      .get("/api/v1/scan/machine/M-100")
      .set("Authorization", bearer(operatorAccessToken))
      .expect(200);

    expect(response.body.asset.id).toBe("M-100");
    expect(response.body.instructions.length).toBeGreaterThanOrEqual(1);
  });

  it("resolves scan context from QR/asset code for in-scope user", async () => {
    const response = await request(app)
      .get("/api/v1/scan/code/QR-M-100")
      .set("Authorization", bearer(operatorAccessToken))
      .expect(200);

    expect(response.body.asset.id).toBe("M-100");
    expect(response.body.codeValue).toBe("QR-M-100");

    await request(app)
      .get("/api/v1/scan/code/QR-M-100")
      .set("Authorization", bearer(outsiderAccessToken))
      .expect(403);
  });

  it("blocks out-of-scope user from line-restricted asset", async () => {
    await request(app)
      .get("/api/v1/scan/machine/M-100")
      .set("Authorization", bearer(outsiderAccessToken))
      .expect(403);
  });

  it("returns published work instruction details for in-scope user", async () => {
    const response = await request(app)
      .get(`/api/v1/work-instructions/${instructionId}`)
      .set("Authorization", bearer(operatorAccessToken))
      .expect(200);

    expect(response.body.publishedVersion.version).toBe(3);
    expect(response.body.signatureRequirement.required).toBe(true);
  });

  it("locks signature re-auth after repeated invalid credential attempts", async () => {
    for (let i = 0; i < env.AUTH_SIGNATURE_MAX_ATTEMPTS; i += 1) {
      await request(app)
        .post(`/api/v1/work-instructions/${instructionId}/signatures`)
        .set("Authorization", bearer(operatorAccessToken))
        .send({
          method: "pin",
          credential: "wrong-pin",
          meaning: "Completed By",
          deviceId: "tablet-a-01"
        })
        .expect(401);
    }

    const locked = await request(app)
      .post(`/api/v1/work-instructions/${instructionId}/signatures`)
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        method: "pin",
        credential: "1234",
        meaning: "Completed By",
        deviceId: "tablet-a-01"
      })
      .expect(423);

    expect(locked.body.error.code).toBe("SIGNATURE_REAUTH_LOCKED");
  });

  it("creates signature with re-auth and writes audit event", async () => {
    const signResponse = await request(app)
      .post(`/api/v1/work-instructions/${instructionId}/signatures`)
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        method: "pin",
        credential: "1234",
        meaning: "Completed By",
        deviceId: "tablet-a-01"
      })
      .expect(201);

    expect(signResponse.body.signatureId).toBeTruthy();

    const auditResponse = await request(app)
      .get("/api/v1/audit-events")
      .set("Authorization", bearer(supervisorAccessToken))
      .query({ entityType: "work_instruction", entityId: instructionId })
      .expect(200);

    const signatureEvent = auditResponse.body.items.find((item: { action: string }) => item.action === "signature.created");
    expect(signatureEvent).toBeTruthy();
  });

  it("blocks operator from audit endpoint without audit permission", async () => {
    await request(app)
      .get("/api/v1/audit-events")
      .set("Authorization", bearer(operatorAccessToken))
      .query({ entityType: "work_instruction", entityId: instructionId })
      .expect(403);
  });

  it("creates issue, enqueues notification, and writes audit events", async () => {
    const issueResponse = await request(app)
      .post("/api/v1/issues")
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        machineId: "M-100",
        category: "safety",
        priority: IssuePriority.high,
        title: "Loose guard",
        description: "Observed loose guard at startup"
      })
      .expect(201);

    expect(issueResponse.body.status).toBe("open");
    expect(issueResponse.body.notificationQueued).toBe(true);
    expect(issueResponse.body.notificationDriver).toBe("memory");
    expect(issueResponse.body.operationReplayed).toBe(false);

    const auditResponse = await request(app)
      .get("/api/v1/audit-events")
      .set("Authorization", bearer(supervisorAccessToken))
      .query({ entityType: "issue", entityId: issueResponse.body.issueId })
      .expect(200);

    const issueEvent = auditResponse.body.items.find((item: { action: string }) => item.action === "issue.created");
    const notificationEvent = auditResponse.body.items.find(
      (item: { action: string }) => item.action === "issue.notification_enqueued"
    );

    expect(issueEvent).toBeTruthy();
    expect(notificationEvent).toBeTruthy();

    const memoryJobs = getInMemoryNotificationJobs();
    expect(memoryJobs).toHaveLength(1);
    expect(memoryJobs[0].issueId).toBe(issueResponse.body.issueId);
  });

  it("lists scoped issues for a machine and blocks out-of-scope users", async () => {
    const created = await request(app)
      .post("/api/v1/issues")
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        machineId: "M-100",
        category: "quality",
        priority: IssuePriority.medium,
        title: "Foam detected",
        description: "Unexpected foam during fill cycle"
      })
      .expect(201);

    const listResponse = await request(app)
      .get("/api/v1/issues")
      .set("Authorization", bearer(operatorAccessToken))
      .query({ machineId: "M-100" })
      .expect(200);

    const listed = listResponse.body.items.find((item: { issueId: string }) => item.issueId === created.body.issueId);
    expect(listed).toBeTruthy();
    expect(listed.reporter.email).toBe("operator1@factory.local");
    expect(listed.assignee).toBeNull();
    expect(listed.resolvedBy).toBeNull();

    await request(app)
      .get("/api/v1/issues")
      .set("Authorization", bearer(outsiderAccessToken))
      .query({ machineId: "M-100" })
      .expect(403);
  });

  it("lists checklist templates for a machine and blocks out-of-scope users", async () => {
    const response = await request(app)
      .get("/api/v1/forms")
      .set("Authorization", bearer(operatorAccessToken))
      .query({ machineId: "M-100" })
      .expect(200);

    const template = response.body.items.find((item: { templateId: string }) => item.templateId === formTemplateId);
    expect(template).toBeTruthy();
    expect(template.fields.length).toBeGreaterThan(0);

    await request(app)
      .get("/api/v1/forms")
      .set("Authorization", bearer(outsiderAccessToken))
      .query({ machineId: "M-100" })
      .expect(403);
  });

  it("submits checklist values and writes audit events", async () => {
    const submission = await request(app)
      .post(`/api/v1/forms/${formTemplateId}/submissions`)
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        machineId: "M-100",
        values: [
          { key: "guard_secured", value: true },
          { key: "pressure_psi", value: 82.5 },
          { key: "startup_mode", value: "production" },
          { key: "notes", value: "No abnormal vibration observed." }
        ]
      })
      .expect(201);

    expect(submission.body.status).toBe("submitted");
    expect(submission.body.valuesStored).toBe(4);
    expect(submission.body.operationReplayed).toBe(false);

    const auditResponse = await request(app)
      .get("/api/v1/audit-events")
      .set("Authorization", bearer(supervisorAccessToken))
      .query({ entityType: "form_submission", entityId: submission.body.submissionId })
      .expect(200);

    const submissionEvent = auditResponse.body.items.find((item: { action: string }) => item.action === "form.submission_created");
    expect(submissionEvent).toBeTruthy();

    await request(app)
      .post(`/api/v1/forms/${formTemplateId}/submissions`)
      .set("Authorization", bearer(outsiderAccessToken))
      .send({
        machineId: "M-100",
        values: [
          { key: "guard_secured", value: true },
          { key: "pressure_psi", value: 80 },
          { key: "startup_mode", value: "dry_run" }
        ]
      })
      .expect(403);
  });

  it("replays idempotent issue create and form submission operations", async () => {
    const issueOperationId = "497a77ba-061b-4fdc-bf13-09d04775f100";
    const issueCreate = await request(app)
      .post("/api/v1/issues")
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        machineId: "M-100",
        category: "quality",
        priority: IssuePriority.medium,
        title: "Idempotent issue",
        description: "First attempt should create record.",
        operationId: issueOperationId
      })
      .expect(201);

    expect(issueCreate.body.operationReplayed).toBe(false);

    const issueReplay = await request(app)
      .post("/api/v1/issues")
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        machineId: "M-100",
        category: "quality",
        priority: IssuePriority.medium,
        title: "Idempotent issue",
        description: "Replay should not duplicate.",
        operationId: issueOperationId
      })
      .expect(200);

    expect(issueReplay.body.operationReplayed).toBe(true);
    expect(issueReplay.body.issueId).toBe(issueCreate.body.issueId);

    const statusOperationId = "4b90d00b-e6b6-4491-83c3-feca7233f1bd";
    const statusCreate = await request(app)
      .patch(`/api/v1/issues/${issueCreate.body.issueId}/status`)
      .set("Authorization", bearer(supervisorAccessToken))
      .send({
        status: "in_progress",
        note: "Started from idempotency test",
        operationId: statusOperationId
      })
      .expect(200);

    expect(statusCreate.body.status).toBe("in_progress");
    expect(statusCreate.body.operationReplayed).toBeUndefined();

    const statusReplay = await request(app)
      .patch(`/api/v1/issues/${issueCreate.body.issueId}/status`)
      .set("Authorization", bearer(supervisorAccessToken))
      .send({
        status: "in_progress",
        note: "Replay should not duplicate history.",
        operationId: statusOperationId
      })
      .expect(200);

    expect(statusReplay.body.status).toBe("in_progress");
    expect(statusReplay.body.operationReplayed).toBe(true);

    const feedOperationId = "7ea25ff4-351b-4577-9dc3-c5ec5db4cbf2";
    const feedCreate = await request(app)
      .post("/api/v1/feed")
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        type: "announcement",
        line: "Line A",
        title: "Idempotent feed post",
        message: "First attempt should create post.",
        operationId: feedOperationId
      })
      .expect(201);

    expect(feedCreate.body.operationReplayed).toBeUndefined();

    const feedReplay = await request(app)
      .post("/api/v1/feed")
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        type: "announcement",
        line: "Line A",
        title: "Idempotent feed post",
        message: "Replay should not duplicate.",
        operationId: feedOperationId
      })
      .expect(200);

    expect(feedReplay.body.operationReplayed).toBe(true);
    expect(feedReplay.body.postId).toBe(feedCreate.body.postId);

    const formOperationId = "71f11b26-a2cf-4ad1-b8ca-71fd163d1000";
    const formCreate = await request(app)
      .post(`/api/v1/forms/${formTemplateId}/submissions`)
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        machineId: "M-100",
        operationId: formOperationId,
        values: [
          { key: "guard_secured", value: true },
          { key: "pressure_psi", value: 81.5 },
          { key: "startup_mode", value: "dry_run" }
        ]
      })
      .expect(201);

    expect(formCreate.body.operationReplayed).toBe(false);

    const formReplay = await request(app)
      .post(`/api/v1/forms/${formTemplateId}/submissions`)
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        machineId: "M-100",
        operationId: formOperationId,
        values: [
          { key: "guard_secured", value: true },
          { key: "pressure_psi", value: 81.5 },
          { key: "startup_mode", value: "dry_run" }
        ]
      })
      .expect(200);

    expect(formReplay.body.operationReplayed).toBe(true);
    expect(formReplay.body.submissionId).toBe(formCreate.body.submissionId);
  });

  it("assigns and resolves issues with scoped supervisor controls", async () => {
    const created = await request(app)
      .post("/api/v1/issues")
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        machineId: "M-100",
        category: "maintenance",
        priority: IssuePriority.high,
        title: "Needs assignment",
        description: "Supervisor should assign and resolve."
      })
      .expect(201);

    const assignToOperator = await request(app)
      .patch(`/api/v1/issues/${created.body.issueId}/assign`)
      .set("Authorization", bearer(supervisorAccessToken))
      .send({ assigneeUserId: operatorUserId })
      .expect(200);

    expect(assignToOperator.body.assignee.email).toBe("operator1@factory.local");

    await request(app)
      .patch(`/api/v1/issues/${created.body.issueId}/assign`)
      .set("Authorization", bearer(supervisorAccessToken))
      .send({ assigneeUserId: outsiderUserId })
      .expect(409);

    const inProgress = await request(app)
      .patch(`/api/v1/issues/${created.body.issueId}/status`)
      .set("Authorization", bearer(supervisorAccessToken))
      .send({ status: "in_progress", note: "Work started" })
      .expect(200);

    expect(inProgress.body.status).toBe("in_progress");
    expect(inProgress.body.resolvedAt).toBeNull();

    const resolved = await request(app)
      .patch(`/api/v1/issues/${created.body.issueId}/status`)
      .set("Authorization", bearer(supervisorAccessToken))
      .send({ status: "resolved", note: "Fixed and verified" })
      .expect(200);

    expect(resolved.body.status).toBe("resolved");
    expect(resolved.body.resolvedBy.email).toBe("supervisor1@factory.local");
    expect(resolved.body.resolvedAt).toBeTruthy();

    const history = await request(app)
      .get(`/api/v1/issues/${created.body.issueId}/history`)
      .set("Authorization", bearer(supervisorAccessToken))
      .expect(200);

    expect(history.body.assignments.length).toBeGreaterThanOrEqual(1);
    expect(history.body.statusHistory.length).toBeGreaterThanOrEqual(3);

    await request(app)
      .patch(`/api/v1/issues/${created.body.issueId}/status`)
      .set("Authorization", bearer(outsiderAccessToken))
      .send({ status: "closed" })
      .expect(403);
  });

  it("creates and lists feed posts with line-scoped access controls", async () => {
    const created = await request(app)
      .post("/api/v1/feed")
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        type: "call_for_help",
        line: "Line A",
        machineId: "M-100",
        title: "Seal pressure check needed",
        message: "Requesting supervisor support before next production run."
      })
      .expect(201);

    expect(created.body.type).toBe("call_for_help");
    expect(created.body.postId).toBeTruthy();

    const listResponse = await request(app)
      .get("/api/v1/feed")
      .set("Authorization", bearer(operatorAccessToken))
      .query({ line: "Line A" })
      .expect(200);

    const listed = listResponse.body.items.find((item: { postId: string }) => item.postId === created.body.postId);
    expect(listed).toBeTruthy();

    const auditResponse = await request(app)
      .get("/api/v1/audit-events")
      .set("Authorization", bearer(supervisorAccessToken))
      .query({ entityType: "feed_post", entityId: created.body.postId })
      .expect(200);

    const feedEvent = auditResponse.body.items.find((item: { action: string }) => item.action === "feed.post_created");
    expect(feedEvent).toBeTruthy();

    await request(app)
      .get("/api/v1/feed")
      .set("Authorization", bearer(outsiderAccessToken))
      .query({ line: "Line A" })
      .expect(403);

    await request(app)
      .post("/api/v1/feed")
      .set("Authorization", bearer(outsiderAccessToken))
      .send({
        type: "announcement",
        line: "Line A",
        title: "Outsider should not post",
        message: "This should fail due to scope."
      })
      .expect(403);
  });

  it("rotates refresh tokens and rejects token reuse", async () => {
    const refreshResponse = await request(app)
      .post("/api/v1/auth/refresh")
      .send({ refreshToken: operatorRefreshToken })
      .expect(200);

    expect(refreshResponse.body.accessToken).toBeTruthy();
    expect(refreshResponse.body.refreshToken).toBeTruthy();
    expect(refreshResponse.body.refreshToken).not.toBe(operatorRefreshToken);

    await request(app)
      .post("/api/v1/auth/refresh")
      .send({ refreshToken: operatorRefreshToken })
      .expect(401);
  });

  it("revokes current session on logout", async () => {
    const loginResponse = await login("operator1@factory.local", "1234");

    await request(app)
      .post("/api/v1/auth/logout")
      .set("Authorization", bearer(loginResponse.accessToken))
      .send({})
      .expect(204);

    await request(app)
      .get("/api/v1/scan/machine/M-100")
      .set("Authorization", bearer(loginResponse.accessToken))
      .expect(401);
  });
});
