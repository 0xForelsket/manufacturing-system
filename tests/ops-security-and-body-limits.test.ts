import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { seedDatabase } from "../prisma/seed.js";
import { app } from "../src/app.js";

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

describe("security middleware + scoped json limits", () => {
  let instructionId = "";

  beforeEach(async () => {
    const seed = await seedDatabase();
    instructionId = seed.instructionId;
  });

  it("applies helmet headers and strips x-powered-by", async () => {
    const response = await request(app).get("/api/v1/health").expect(200);

    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.headers["x-powered-by"]).toBeUndefined();
  });

  it("allows configured CORS origins", async () => {
    const response = await request(app)
      .get("/api/v1/health")
      .set("Origin", "http://localhost:5173")
      .expect(200);

    expect(response.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
  });

  it("rejects oversized payloads on default-json endpoints", async () => {
    const response = await request(app)
      .post("/api/v1/auth/login")
      .send({
        email: "operator1@factory.local",
        secret: "x".repeat(120 * 1024)
      })
      .expect(413);

    expect(response.body.error.code).toBe("PAYLOAD_TOO_LARGE");
  });

  it("allows large JSON bodies for publish and integration sync overrides", async () => {
    const supervisor = await login("supervisor1@factory.local", "9999");
    const largeText = "x".repeat(120 * 1024);

    await request(app)
      .post(`/api/v1/work-instructions/${instructionId}/publish`)
      .set("Authorization", bearer(supervisor.accessToken))
      .send({
        content: {
          blocks: [{ id: "b1", text: largeText }]
        },
        assignRetraining: false
      })
      .expect(201);

    await request(app)
      .post("/api/v1/mes/integration-sync")
      .set("Authorization", bearer(supervisor.accessToken))
      .send({
        line: "Line A",
        system: "erp",
        direction: "inbound",
        entityType: "work_order",
        entityId: "WO-LARGE-PAYLOAD",
        payload: {
          message: largeText
        }
      })
      .expect(201);
  });
});
