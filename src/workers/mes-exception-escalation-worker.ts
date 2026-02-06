import { env } from "../config.js";
import { logger } from "../lib/logger.js";
import { processExceptionEscalations } from "../services/mes-exception-escalation-service.js";
import {
  markWorkerFailure,
  markWorkerStarting,
  markWorkerStopping,
  markWorkerSuccess
} from "../services/worker-heartbeat-service.js";

const workerName = "mes-escalations";
const intervalMs = env.MES_EXCEPTION_ESCALATION_INTERVAL_SECONDS * 1000;
let shuttingDown = false;

async function runCycle(): Promise<void> {
  const startedAt = Date.now();

  try {
    const result = await processExceptionEscalations();
    await markWorkerSuccess(workerName, Date.now() - startedAt, result.scanned, result.escalated, new Date());

    if (result.escalated > 0) {
      logger.info(
        {
          worker: workerName,
          escalated: result.escalated,
          scanned: result.scanned,
          events: result.events.map((event) => `${event.exceptionId}:${event.escalationLevel}`)
        },
        "MES escalation worker processed overdue exceptions"
      );
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown worker cycle error";
    await markWorkerFailure(workerName, message, new Date());
    logger.error(
      {
        worker: workerName,
        error: error instanceof Error ? { name: error.name, message: error.message, stack: error.stack } : error
      },
      "MES escalation worker cycle failed"
    );
  }
}

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  await markWorkerStopping(workerName, new Date());
  logger.info({ worker: workerName, signal }, "MES escalation worker shutting down");
  process.exit(0);
}

void markWorkerStarting(workerName, env.MES_EXCEPTION_ESCALATION_INTERVAL_SECONDS, new Date()).catch((error) => {
  logger.error(
    {
      worker: workerName,
      error: error instanceof Error ? { name: error.name, message: error.message, stack: error.stack } : error
    },
    "Failed to mark worker startup heartbeat"
  );
});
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

logger.info(
  {
    worker: workerName,
    intervalSeconds: env.MES_EXCEPTION_ESCALATION_INTERVAL_SECONDS
  },
  "MES escalation worker started"
);
