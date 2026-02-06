import request, { type Response } from "supertest";

interface SmokeResult {
  endpoint: string;
  status: number;
  ok: boolean;
  detail?: string;
  contentType?: string | undefined;
}

async function checkEndpoint(
  endpoint: string,
  call: (endpoint: string) => Promise<Response | globalThis.Response>
): Promise<SmokeResult> {
  const response = await call(endpoint);
  const status = response.status;
  const ok = status >= 200 && status < 300;
  const contentType = response.headers.get?.("content-type") ?? response.headers["content-type"];

  let detail: string | undefined;
  if (!ok) {
    if ("text" in response && typeof response.text === "function") {
      detail = await response.text();
    } else if ("text" in response && typeof response.text === "string") {
      detail = response.text;
    }
  }

  return {
    endpoint,
    status,
    ok,
    detail,
    contentType
  };
}

async function run(): Promise<void> {
  const baseUrl = process.env.API_BASE_URL;
  const useRemoteServer = Boolean(baseUrl);

  const call = useRemoteServer
    ? (endpoint: string) => fetch(`${baseUrl}${endpoint}`)
    : async (endpoint: string) => {
      const { app } = await import("../../src/app.js");
      return request(app).get(`/api/v1${endpoint}`);
    };

  const checks = await Promise.all([
    checkEndpoint("/health", call),
    checkEndpoint("/health/ready", call),
    checkEndpoint("/metrics", call)
  ]);

  for (const check of checks) {
    const line = `${check.ok ? "PASS" : "FAIL"} ${check.endpoint} -> ${check.status}`;
    // eslint-disable-next-line no-console
    console.log(line);

    if (!check.ok && check.detail) {
      // eslint-disable-next-line no-console
      console.error(check.detail);
    }
  }

  const metrics = checks.find((check) => check.endpoint === "/metrics");
  if (!metrics?.contentType?.includes("text/plain")) {
    // eslint-disable-next-line no-console
    console.error("FAIL /metrics content-type is not text/plain");
    process.exit(1);
  }

  const failed = checks.find((check) => !check.ok);
  if (failed) {
    process.exit(1);
  }

  process.exit(0);
}

void run();
