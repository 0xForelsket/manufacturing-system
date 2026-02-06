const baseUrl = process.env.API_BASE_URL ?? "http://127.0.0.1:3000/api/v1";

interface SmokeResult {
  endpoint: string;
  status: number;
  ok: boolean;
  detail?: string;
}

async function checkEndpoint(endpoint: string): Promise<SmokeResult> {
  const response = await fetch(`${baseUrl}${endpoint}`);

  return {
    endpoint,
    status: response.status,
    ok: response.ok,
    detail: response.ok ? undefined : await response.text()
  };
}

async function run(): Promise<void> {
  const checks = await Promise.all([
    checkEndpoint("/health"),
    checkEndpoint("/health/ready"),
    checkEndpoint("/metrics")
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

  const metricsResponse = await fetch(`${baseUrl}/metrics`);
  if (!metricsResponse.headers.get("content-type")?.includes("text/plain")) {
    // eslint-disable-next-line no-console
    console.error("FAIL /metrics content-type is not text/plain");
    process.exit(1);
  }

  const failed = checks.find((check) => !check.ok);
  if (failed) {
    process.exit(1);
  }
}

void run();
