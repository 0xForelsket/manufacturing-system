import { AppError } from "../src/lib/errors.js";
import { fetchMesKpiSnapshot, type MesKpiFetch } from "../src/services/mes-kpi-adapter.js";

function createValidUpstreamPayload(line: string): unknown {
  const capturedAt = new Date().toISOString();
  return {
    line,
    windowMinutes: 60,
    capturedAt,
    items: [
      {
        kpiKey: "throughput_units_per_hour",
        label: "Throughput",
        value: 154,
        unit: "units_per_hour",
        target: 160,
        trend: "up",
        status: "watch",
        capturedAt
      }
    ]
  };
}

describe("MES KPI adapter retry and timeout controls", () => {
  it("retries transient upstream failures and succeeds within configured attempts", async () => {
    let attempts = 0;

    const fetchImpl: MesKpiFetch = async () => {
      attempts += 1;
      if (attempts < 3) {
        return new Response(JSON.stringify({ error: "temporary unavailable" }), {
          status: 503,
          headers: {
            "content-type": "application/json"
          }
        });
      }

      return new Response(JSON.stringify(createValidUpstreamPayload("Line A")), {
        status: 200,
        headers: {
          "content-type": "application/json"
        }
      });
    };

    const snapshot = await fetchMesKpiSnapshot(
      {
        line: "Line A",
        windowMinutes: 60
      },
      {
        driver: "http",
        baseUrl: "http://mes.example.local",
        timeoutMs: 50,
        maxAttempts: 3,
        retryBaseDelayMs: 1,
        fetchImpl
      }
    );

    expect(attempts).toBe(3);
    expect(snapshot.source.driver).toBe("http");
    expect(snapshot.source.attempts).toBe(3);
    expect(snapshot.items).toHaveLength(1);
  });

  it("returns MES_TIMEOUT after configured retry attempts are exhausted", async () => {
    let attempts = 0;

    const fetchImpl: MesKpiFetch = async (_input, init) => {
      attempts += 1;
      return await new Promise<Response>((_resolve, reject) => {
        const guard = setTimeout(() => {
          reject(new Error("fetch should have been aborted before guard timeout"));
        }, 1000);

        const signal = init?.signal;
        if (!signal) {
          return;
        }

        signal.addEventListener(
          "abort",
          () => {
            clearTimeout(guard);
            const error = new Error("aborted");
            error.name = "AbortError";
            reject(error);
          },
          { once: true }
        );
      });
    };

    let caught: unknown;
    try {
      await fetchMesKpiSnapshot(
        {
          line: "Line A",
          windowMinutes: 60
        },
        {
          driver: "http",
          baseUrl: "http://mes.example.local",
          timeoutMs: 5,
          maxAttempts: 2,
          retryBaseDelayMs: 1,
          fetchImpl
        }
      );
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(AppError);
    const appError = caught as AppError;
    expect(appError.code).toBe("MES_TIMEOUT");
    expect(appError.statusCode).toBe(504);
    expect(attempts).toBe(2);
    expect(appError.details).toMatchObject({
      attempts: 2,
      maxAttempts: 2
    });
  });
});
