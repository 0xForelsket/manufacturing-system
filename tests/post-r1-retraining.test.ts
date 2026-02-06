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

describe("R2 retraining from instruction republish", () => {
  let instructionId = "";
  let operatorAccessToken = "";
  let supervisorAccessToken = "";

  beforeEach(async () => {
    const seed = await seedDatabase();
    instructionId = seed.instructionId;

    await resetRateLimitStores();

    operatorAccessToken = (await login("operator1@factory.local", "1234")).accessToken;
    supervisorAccessToken = (await login("supervisor1@factory.local", "9999")).accessToken;
  });

  afterAll(async () => {
    await closeRateLimitStores();
    await prisma.$disconnect();
  });

  it("blocks operator from republish endpoint", async () => {
    await request(app)
      .post(`/api/v1/work-instructions/${instructionId}/publish`)
      .set("Authorization", bearer(operatorAccessToken))
      .send({
        content: {
          steps: [{ order: 1, text: "Updated republish attempt by operator." }]
        }
      })
      .expect(403);
  });

  it("republishes instruction and creates retraining assignments", async () => {
    const published = await request(app)
      .post(`/api/v1/work-instructions/${instructionId}/publish`)
      .set("Authorization", bearer(supervisorAccessToken))
      .send({
        content: {
          steps: [
            { order: 1, text: "Verify guard position and lock before startup." },
            { order: 2, text: "Confirm pressure range with calibrated gauge." }
          ]
        },
        dueInDays: 10,
        assignRetraining: true
      })
      .expect(201);

    expect(published.body.version).toBe(4);
    expect(published.body.retraining.enabled).toBe(true);
    expect(published.body.retraining.assignmentsCreated).toBe(2);
    expect(published.body.retraining.skillId).toBeTruthy();

    const instruction = await request(app)
      .get(`/api/v1/work-instructions/${instructionId}`)
      .set("Authorization", bearer(operatorAccessToken))
      .expect(200);

    expect(instruction.body.publishedVersion.version).toBe(4);

    const instructionList = await request(app)
      .get("/api/v1/work-instructions")
      .set("Authorization", bearer(operatorAccessToken))
      .query({ line: "Line A" })
      .expect(200);

    expect(
      instructionList.body.items.some(
        (item: { instructionId: string; publishedVersion: { version: number } }) =>
          item.instructionId === instructionId && item.publishedVersion.version === 4
      )
    ).toBe(true);

    const publishedVersions = await prisma.instructionVersion.findMany({
      where: {
        workInstructionId: instructionId,
        status: "published"
      }
    });
    expect(publishedVersions).toHaveLength(1);
    expect(publishedVersions[0]?.id).toBe(published.body.versionId);

    const assignments = await prisma.skillAssignment.findMany({
      where: {
        triggeredByInstructionVersionId: published.body.versionId
      },
      include: {
        skill: true
      }
    });
    expect(assignments).toHaveLength(2);
    expect(assignments.every((assignment) => assignment.skill.sourceInstructionId === instructionId)).toBe(true);
  });

  it("creates new retraining assignments per published revision", async () => {
    const firstPublish = await request(app)
      .post(`/api/v1/work-instructions/${instructionId}/publish`)
      .set("Authorization", bearer(supervisorAccessToken))
      .send({
        content: {
          steps: [{ order: 1, text: "First republish revision." }]
        },
        assignRetraining: true
      })
      .expect(201);

    const secondPublish = await request(app)
      .post(`/api/v1/work-instructions/${instructionId}/publish`)
      .set("Authorization", bearer(supervisorAccessToken))
      .send({
        content: {
          steps: [{ order: 1, text: "Second republish revision." }]
        },
        assignRetraining: true
      })
      .expect(201);

    expect(secondPublish.body.version).toBe(firstPublish.body.version + 1);

    const assignments = await prisma.skillAssignment.findMany({
      where: {
        skill: {
          sourceInstructionId: instructionId
        },
        triggeredByInstructionVersionId: {
          not: null
        }
      }
    });

    expect(assignments).toHaveLength(4);
  });
});
