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

describe("R2 MES KPI feed adapter", () => {
  let supervisorUserId = "";
  let supervisorAccessToken = "";
  let outsiderAccessToken = "";

  beforeEach(async () => {
    const seed = await seedDatabase();
    supervisorUserId = seed.supervisorId;
    await resetRateLimitStores();

    supervisorAccessToken = (await login("supervisor1@factory.local", "9999")).accessToken;
    outsiderAccessToken = (await login("operator2@factory.local", "2222")).accessToken;
  });

  afterAll(async () => {
    await closeRateLimitStores();
    await prisma.$disconnect();
  });

  it("returns a line-scoped KPI snapshot with stable contract fields", async () => {
    const response = await request(app)
      .get("/api/v1/mes/kpis")
      .set("Authorization", bearer(supervisorAccessToken))
      .query({
        line: "Line A",
        windowMinutes: 60
      })
      .expect(200);

    expect(response.body.line).toBe("Line A");
    expect(response.body.windowMinutes).toBe(60);
    expect(response.body.machineId).toBeNull();
    expect(response.body.source.driver).toBe("mock");
    expect(response.body.source.attempts).toBe(1);
    expect(response.body.items.length).toBeGreaterThanOrEqual(3);
    expect(response.body.items.every((item: { kpiKey?: string; status?: string; target?: number }) =>
      typeof item.kpiKey === "string" &&
      typeof item.target === "number" &&
      ["on_track", "watch", "off_track"].includes(item.status ?? "")
    )).toBe(true);

    const summaryCount = response.body.summary.onTrack + response.body.summary.watch + response.body.summary.offTrack;
    expect(summaryCount).toBe(response.body.items.length);

    await request(app)
      .get("/api/v1/mes/kpis")
      .set("Authorization", bearer(outsiderAccessToken))
      .query({
        line: "Line A"
      })
      .expect(403);
  });

  it("validates machine-line scope and supports machine-specific KPI query", async () => {
    const machineScoped = await request(app)
      .get("/api/v1/mes/kpis")
      .set("Authorization", bearer(supervisorAccessToken))
      .query({
        line: "Line A",
        machineId: "M-100",
        windowMinutes: 30
      })
      .expect(200);

    expect(machineScoped.body.machineId).toBe("M-100");
    expect(machineScoped.body.items.every((item: { machineId: string | null }) => item.machineId === "M-100")).toBe(true);

    await prisma.userScope.create({
      data: {
        userId: supervisorUserId,
        scopeType: "line",
        scopeValue: "Line B"
      }
    });

    await request(app)
      .get("/api/v1/mes/kpis")
      .set("Authorization", bearer(supervisorAccessToken))
      .query({
        line: "Line B",
        machineId: "M-100"
      })
      .expect(409);
  });
});
