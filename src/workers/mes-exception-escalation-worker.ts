import { env } from "../config.js";
import { processExceptionEscalations } from "../services/mes-exception-escalation-service.js";

const intervalMs = env.MES_EXCEPTION_ESCALATION_INTERVAL_SECONDS * 1000;
let shuttingDown = false;

async function runCycle(): Promise<void> {
  try {
    const result = await processExceptionEscalations();
    if (result.escalated > 0) {
      // eslint-disable-next-line no-console
      console.log(
        `[mes-escalations] escalated=${result.escalated} scanned=${result.scanned} events=${result.events
          .map((event) => `${event.exceptionId}:${event.escalationLevel}`)
          .join(",")}`
      );
    }
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error("[mes-escalations] cycle failed", error);
  }
}

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  // eslint-disable-next-line no-console
  console.log(`[mes-escalations] received ${signal}, shutting down`);
  process.exit(0);
}

void runCycle();
const timer = setInterval(() => {
  void runCycle();
}, intervalMs);

process.on("SIGINT", () => {
  clearInterval(timer);
  void shutdown("SIGINT");
});

process.on("SIGTERM", () => {
  clearInterval(timer);
  void shutdown("SIGTERM");
});

// eslint-disable-next-line no-console
console.log(`[mes-escalations] worker started; interval=${env.MES_EXCEPTION_ESCALATION_INTERVAL_SECONDS}s`);
