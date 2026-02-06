import request from "supertest";
import { describe, expect, it } from "vitest";
import { app } from "../src/app.js";

describe("metrics endpoint contract", () => {
  it("returns prometheus text format with required MES metric families", async () => {
    await request(app).get("/api/v1/health").expect(200);

    const response = await request(app).get("/api/v1/metrics").expect(200);

    expect(response.headers["content-type"]).toContain("text/plain");
    expect(response.text).toContain("mes_http_requests_total");
    expect(response.text).toContain("mes_http_request_duration_seconds");
    expect(response.text).toContain("mes_readiness_check");
    expect(response.text).toContain("mes_worker_heartbeat_age_seconds");
    expect(response.text).toContain("mes_worker_last_cycle_duration_ms");
    expect(response.text).toContain("mes_worker_total_cycles");
    expect(response.text).toContain("mes_worker_total_escalated");
  });
});
