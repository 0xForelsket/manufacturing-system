import { Job, Processor, Worker } from "bullmq";
import { env } from "../config.js";
import { getRedisConnectionOptions } from "../lib/redis-connection.js";
import { ISSUE_NOTIFICATION_QUEUE_NAME, IssueCreatedNotificationPayload } from "../services/notification-queue.js";

export function createIssueNotificationWorker(
  processor?: Processor<IssueCreatedNotificationPayload>
): Worker<IssueCreatedNotificationPayload> {
  if (env.QUEUE_DRIVER !== "redis") {
    throw new Error("Notification worker requires QUEUE_DRIVER=redis");
  }

  const defaultProcessor: Processor<IssueCreatedNotificationPayload> = async (
    job: Job<IssueCreatedNotificationPayload>
  ) => {
    // Placeholder processor: in R1 we only verify enqueue + worker pipeline wiring.
    // Downstream channels (email/push/webhook) are added in later stories.
    // eslint-disable-next-line no-console
    console.log("Processing issue notification job", job.id, job.data);
  };

  return new Worker<IssueCreatedNotificationPayload>(
    ISSUE_NOTIFICATION_QUEUE_NAME,
    processor ?? defaultProcessor,
    { connection: getRedisConnectionOptions() }
  );
}

function isEntrypointExecution(): boolean {
  return typeof process.argv[1] === "string" && process.argv[1].endsWith("issue-notification-worker.ts");
}

if (isEntrypointExecution()) {
  const worker = createIssueNotificationWorker();

  worker.on("completed", (job) => {
    // eslint-disable-next-line no-console
    console.log("Issue notification job completed", job.id);
  });

  worker.on("failed", (job, err) => {
    // eslint-disable-next-line no-console
    console.error("Issue notification job failed", job?.id, err.message);
  });

  process.on("SIGINT", async () => {
    await worker.close();
    process.exit(0);
  });

  // eslint-disable-next-line no-console
  console.log("Issue notification worker started");
}
