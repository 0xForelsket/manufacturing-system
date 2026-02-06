import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { app } from "../src/app.js";
import { seedDatabase } from "../prisma/seed.js";

type LoginResponse = {
  accessToken: string;
};

function bearer(accessToken: string): string {
  return `Bearer ${accessToken}`;
}

async function login(email: string, secret: string): Promise<LoginResponse> {
  const response = await request(app).post("/api/v1/auth/login").send({ email, secret }).expect(200);
  return response.body;
}

describe("cursor + schema hardening", () => {
  let instructionId = "";

  beforeEach(async () => {
    const seed = await seedDatabase();
    instructionId = seed.instructionId;
  });

  it("returns cursor page metadata for audit events", async () => {
    const supervisor = await login("supervisor1@factory.local", "9999");
    const operator = await login("operator1@factory.local", "1234");

    await request(app)
      .post(`/api/v1/work-instructions/${instructionId}/signatures`)
      .set("Authorization", bearer(operator.accessToken))
      .send({
        method: "password",
        credential: "1234",
        meaning: "Completed By",
        deviceId: "TAB-A1"
      })
      .expect(201);

    await request(app)
      .post(`/api/v1/work-instructions/${instructionId}/signatures`)
      .set("Authorization", bearer(operator.accessToken))
      .send({
        method: "password",
        credential: "1234",
        meaning: "Verified By",
        deviceId: "TAB-A1"
      })
      .expect(201);

    const page1 = await request(app)
      .get("/api/v1/audit-events")
      .set("Authorization", bearer(supervisor.accessToken))
      .query({
        entityType: "work_instruction",
        entityId: instructionId,
        action: "signature.created",
        limit: 1
      })
      .expect(200);

    expect(page1.body.items).toHaveLength(1);
    expect(page1.body.page.hasMore).toBe(true);
    expect(typeof page1.body.page.nextCursor).toBe("string");

    const page2 = await request(app)
      .get("/api/v1/audit-events")
      .set("Authorization", bearer(supervisor.accessToken))
      .query({
        entityType: "work_instruction",
        entityId: instructionId,
        action: "signature.created",
        limit: 1,
        cursor: page1.body.page.nextCursor
      })
      .expect(200);

    expect(page2.body.items).toHaveLength(1);
    expect(page2.body.items[0].id).not.toBe(page1.body.items[0].id);
  });

  it("rejects exception cursor usage when sort is not createdAt", async () => {
    const operator = await login("operator1@factory.local", "1234");

    await request(app)
      .post("/api/v1/mes/exceptions")
      .set("Authorization", bearer(operator.accessToken))
      .send({
        line: "Line A",
        type: "quality",
        severity: "high",
        title: "Cursor guard test"
      })
      .expect(201);

    const response = await request(app)
      .get("/api/v1/mes/exceptions")
      .set("Authorization", bearer(operator.accessToken))
      .query({
        line: "Line A",
        sort: "severity",
        cursor: "bogus"
      })
      .expect(400);

    expect(response.body.error.code).toBe("CURSOR_SORT_NOT_SUPPORTED");
  });

  it("enforces bounded object payloads and strict planner defaults", async () => {
    const supervisor = await login("supervisor1@factory.local", "9999");

    await request(app)
      .post(`/api/v1/work-instructions/${instructionId}/publish`)
      .set("Authorization", bearer(supervisor.accessToken))
      .send({
        content: ["invalid-array-content"]
      })
      .expect(422);

    await request(app)
      .post("/api/v1/mes/planner/templates")
      .set("Authorization", bearer(supervisor.accessToken))
      .send({
        line: "Line A",
        name: `Invalid Defaults ${Date.now()}`,
        scheduleDefaults: {
          unsupportedKey: "x"
        }
      })
      .expect(422);

    await request(app)
      .put("/api/v1/mes/preferences")
      .set("Authorization", bearer(supervisor.accessToken))
      .send({
        line: "Line A",
        namespace: "mes.dashboard.layout",
        payload: {
          unsupported: true
        }
      })
      .expect(422);

    const acceptedUnknownNamespace = await request(app)
      .put("/api/v1/mes/preferences")
      .set("Authorization", bearer(supervisor.accessToken))
      .send({
        line: "Line A",
        namespace: "custom.namespace",
        payload: {
          unsupported: true
        }
      })
      .expect(200);

    expect(acceptedUnknownNamespace.body.namespace).toBe("custom.namespace");
  });
});
