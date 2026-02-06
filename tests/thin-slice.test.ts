import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/lib/prisma.js";
import { seedDatabase } from "../prisma/seed.js";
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

describe("Standalone MES + Training foundations", () => {
  let instructionId = "";
  let operatorAccessToken = "";
  let operatorRefreshToken = "";
  let supervisorAccessToken = "";
  let outsiderAccessToken = "";

  beforeEach(async () => {
    const seed = await seedDatabase();
    instructionId = seed.instructionId;

    await resetRateLimitStores();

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
    expect(response.body.user.permissions).not.toContain("scan:read");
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
    await request(app)
      .get("/api/v1/mes/work-orders")
      .query({ line: "Line A" })
      .expect(401);
  });

  it("returns work instruction details and records signatures", async () => {
    const instruction = await request(app)
      .get(`/api/v1/work-instructions/${instructionId}`)
      .set("Authorization", bearer(operatorAccessToken))
      .expect(200);

    expect(instruction.body.publishedVersion.version).toBe(3);

    const signature = await request(app)
      .post(`/api/v1/work-instructions/${instructionId}/signatures`)
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        method: "pin",
        credential: "1234",
        meaning: "Completed By",
        deviceId: "tablet-a-01"
      })
      .expect(201);

    expect(signature.body.documentId).toBe(instructionId);

    const audit = await request(app)
      .get("/api/v1/audit-events")
      .set("Authorization", bearer(supervisorAccessToken))
      .query({
        entityType: "work_instruction",
        entityId: instructionId,
        action: "signature.created"
      })
      .expect(200);

    expect(audit.body.items.length).toBeGreaterThanOrEqual(1);

    await request(app)
      .get("/api/v1/audit-events")
      .set("Authorization", bearer(operatorAccessToken))
      .query({
        entityType: "work_instruction",
        entityId: instructionId
      })
      .expect(403);
  });

  it("enforces line scope for training instruction list", async () => {
    const inScope = await request(app)
      .get("/api/v1/work-instructions")
      .set("Authorization", bearer(supervisorAccessToken))
      .query({ line: "Line A" })
      .expect(200);

    expect(inScope.body.items.length).toBeGreaterThanOrEqual(1);

    await request(app)
      .get("/api/v1/work-instructions")
      .set("Authorization", bearer(outsiderAccessToken))
      .query({ line: "Line A" })
      .expect(403);
  });

  it("rotates refresh tokens and revokes session on logout", async () => {
    const refreshed = await request(app)
      .post("/api/v1/auth/refresh")
      .send({ refreshToken: operatorRefreshToken })
      .expect(200);

    expect(refreshed.body.accessToken).toBeTruthy();
    expect(refreshed.body.refreshToken).toBeTruthy();

    await request(app)
      .post("/api/v1/auth/logout")
      .set("Authorization", bearer(refreshed.body.accessToken))
      .send({})
      .expect(204);

    await request(app)
      .get("/api/v1/work-instructions")
      .set("Authorization", bearer(refreshed.body.accessToken))
      .query({ line: "Line A" })
      .expect(401);
  });
});
