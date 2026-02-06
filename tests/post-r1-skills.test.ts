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

describe("Post-R1 skills matrix core", () => {
  let operatorUserId = "";
  let supervisorUserId = "";
  let outsiderUserId = "";
  let seededSkillId = "";
  let operatorAccessToken = "";
  let supervisorAccessToken = "";
  let outsiderAccessToken = "";

  beforeEach(async () => {
    const seed = await seedDatabase();
    operatorUserId = seed.operatorId;
    supervisorUserId = seed.supervisorId;
    outsiderUserId = seed.outsiderId;
    seededSkillId = seed.skillId;

    await resetRateLimitStores();

    operatorAccessToken = (await login("operator1@factory.local", "1234")).accessToken;
    supervisorAccessToken = (await login("supervisor1@factory.local", "9999")).accessToken;
    outsiderAccessToken = (await login("operator2@factory.local", "2222")).accessToken;
  });

  afterAll(async () => {
    await closeRateLimitStores();
    await prisma.$disconnect();
  });

  it("creates and lists line-scoped skills", async () => {
    const created = await request(app)
      .post("/api/v1/skills")
      .set("Authorization", bearer(supervisorAccessToken))
      .send({
        key: "Torque_Verification",
        name: "Torque Verification",
        description: "Verify torque settings before production run.",
        line: "Line A"
      })
      .expect(201);

    expect(created.body.key).toBe("torque_verification");
    expect(created.body.line).toBe("Line A");

    await request(app)
      .post("/api/v1/skills")
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        key: "operator_should_not_create",
        name: "Operator should not create",
        line: "Line A"
      })
      .expect(403);

    const listed = await request(app)
      .get("/api/v1/skills")
      .set("Authorization", bearer(operatorAccessToken))
      .query({ line: "Line A" })
      .expect(200);

    expect(listed.body.items.some((item: { skillId: string }) => item.skillId === created.body.skillId)).toBe(true);

    await request(app)
      .get("/api/v1/skills")
      .set("Authorization", bearer(outsiderAccessToken))
      .query({ line: "Line A" })
      .expect(403);
  });

  it("assigns skills and lets operators progress only their own assignments", async () => {
    await request(app)
      .post("/api/v1/skills/assignments")
      .set("Authorization", bearer(supervisorAccessToken))
      .send({
        line: "Line A",
        skillId: seededSkillId,
        assigneeUserId: outsiderUserId
      })
      .expect(409);

    const assignment = await request(app)
      .post("/api/v1/skills/assignments")
      .set("Authorization", bearer(supervisorAccessToken))
      .send({
        line: "Line A",
        skillId: seededSkillId,
        assigneeUserId: operatorUserId,
        note: "Complete this before next startup."
      })
      .expect(201);

    expect(assignment.body.status).toBe("assigned");
    expect(assignment.body.assignee.id).toBe(operatorUserId);

    const inProgress = await request(app)
      .patch(`/api/v1/skills/assignments/${assignment.body.assignmentId}/status`)
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        status: "in_progress",
        note: "Working through startup qualification now."
      })
      .expect(200);

    expect(inProgress.body.status).toBe("in_progress");

    const completed = await request(app)
      .patch(`/api/v1/skills/assignments/${assignment.body.assignmentId}/status`)
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        status: "completed",
        note: "Completed with supervisor observation."
      })
      .expect(200);

    expect(completed.body.status).toBe("completed");
    expect(completed.body.completedBy.id).toBe(operatorUserId);
    expect(completed.body.completedAt).toBeTruthy();

    const supervisorAssignment = await request(app)
      .post("/api/v1/skills/assignments")
      .set("Authorization", bearer(supervisorAccessToken))
      .send({
        line: "Line A",
        skillId: seededSkillId,
        assigneeUserId: supervisorUserId
      })
      .expect(201);

    await request(app)
      .patch(`/api/v1/skills/assignments/${supervisorAssignment.body.assignmentId}/status`)
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        status: "completed"
      })
      .expect(403);
  });

  it("returns scoped matrix views for supervisors and operators", async () => {
    const supervisorMatrix = await request(app)
      .get("/api/v1/skills/matrix")
      .set("Authorization", bearer(supervisorAccessToken))
      .query({ line: "Line A" })
      .expect(200);

    expect(supervisorMatrix.body.line).toBe("Line A");
    expect(supervisorMatrix.body.skills.length).toBeGreaterThanOrEqual(1);
    expect(supervisorMatrix.body.users.some((user: { id: string }) => user.id === operatorUserId)).toBe(true);
    expect(supervisorMatrix.body.cells.some((cell: { userId: string }) => cell.userId === operatorUserId)).toBe(true);

    const operatorMatrix = await request(app)
      .get("/api/v1/skills/matrix")
      .set("Authorization", bearer(operatorAccessToken))
      .query({ line: "Line A" })
      .expect(200);

    expect(operatorMatrix.body.users).toHaveLength(1);
    expect(operatorMatrix.body.users[0].id).toBe(operatorUserId);
    expect(operatorMatrix.body.cells.every((cell: { userId: string }) => cell.userId === operatorUserId)).toBe(true);
  });
});
