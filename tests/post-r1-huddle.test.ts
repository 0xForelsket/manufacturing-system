import request from "supertest";
import { IssuePriority } from "@prisma/client";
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

describe("R2 huddle board core", () => {
  let operatorUserId = "";
  let supervisorUserId = "";
  let outsiderUserId = "";
  let seededHuddleCardId = "";
  let operatorAccessToken = "";
  let supervisorAccessToken = "";
  let outsiderAccessToken = "";

  beforeEach(async () => {
    const seed = await seedDatabase();
    operatorUserId = seed.operatorId;
    supervisorUserId = seed.supervisorId;
    outsiderUserId = seed.outsiderId;
    seededHuddleCardId = seed.huddleCardId;

    await resetRateLimitStores();

    operatorAccessToken = (await login("operator1@factory.local", "1234")).accessToken;
    supervisorAccessToken = (await login("supervisor1@factory.local", "9999")).accessToken;
    outsiderAccessToken = (await login("operator2@factory.local", "2222")).accessToken;
  });

  afterAll(async () => {
    await closeRateLimitStores();
    await prisma.$disconnect();
  });

  it("returns a line-scoped board snapshot with blockers, open issues, and calls for help", async () => {
    const createdIssue = await request(app)
      .post("/api/v1/issues")
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        machineId: "M-100",
        category: "quality",
        priority: IssuePriority.high,
        title: "Foam variance at startup",
        description: "Observed unstable foam in first run."
      })
      .expect(201);

    const board = await request(app)
      .get("/api/v1/huddle/board")
      .set("Authorization", bearer(supervisorAccessToken))
      .query({ line: "Line A" })
      .expect(200);

    expect(board.body.line).toBe("Line A");
    expect(board.body.blockers.some((card: { cardId: string }) => card.cardId === seededHuddleCardId)).toBe(true);
    expect(board.body.openIssues.some((item: { issueId: string }) => item.issueId === createdIssue.body.issueId)).toBe(true);
    expect(board.body.callsForHelp.length).toBeGreaterThanOrEqual(1);
    expect(board.body.summary.callsForHelp).toBeGreaterThanOrEqual(1);

    await request(app)
      .get("/api/v1/huddle/board")
      .set("Authorization", bearer(outsiderAccessToken))
      .query({ line: "Line A" })
      .expect(403);
  });

  it("creates and updates blockers with owner scope checks", async () => {
    await request(app)
      .post("/api/v1/huddle/cards")
      .set("Authorization", bearer(supervisorAccessToken))
      .send({
        line: "Line A",
        title: "Out-of-scope owner should fail",
        ownerUserId: outsiderUserId
      })
      .expect(409);

    const created = await request(app)
      .post("/api/v1/huddle/cards")
      .set("Authorization", bearer(supervisorAccessToken))
      .send({
        line: "Line A",
        title: "Photoeye dust accumulation",
        description: "Clean photoeye and validate alignment.",
        ownerUserId: operatorUserId
      })
      .expect(201);

    expect(created.body.status).toBe("open");
    expect(created.body.owner.id).toBe(operatorUserId);

    const updatedByOperator = await request(app)
      .patch(`/api/v1/huddle/cards/${created.body.cardId}`)
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        status: "in_progress"
      })
      .expect(200);

    expect(updatedByOperator.body.status).toBe("in_progress");

    const updatedBySupervisor = await request(app)
      .patch(`/api/v1/huddle/cards/${created.body.cardId}`)
      .set("Authorization", bearer(supervisorAccessToken))
      .send({
        status: "done",
        ownerUserId: supervisorUserId,
        dueAt: null
      })
      .expect(200);

    expect(updatedBySupervisor.body.status).toBe("done");
    expect(updatedBySupervisor.body.owner.id).toBe(supervisorUserId);
    expect(updatedBySupervisor.body.dueAt).toBeNull();
  });
});
