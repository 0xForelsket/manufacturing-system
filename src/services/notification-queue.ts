import { Queue } from "bullmq";
import { env } from "../config.js";
import { getRedisConnectionOptions } from "../lib/redis-connection.js";

export interface IssueCreatedNotificationPayload {
  issueId: string;
  reporterUserId: string;
  machineId: string;
  category: string;
  priority: string;
  createdAt: string;
}

interface InMemoryIssueNotificationJob extends IssueCreatedNotificationPayload {
  jobId: string;
}

export interface NotificationEnqueueResult {
  jobId: string;
  driver: "redis" | "memory";
}

export const ISSUE_NOTIFICATION_QUEUE_NAME = "issue-notifications";

let issueNotificationQueue: Queue<IssueCreatedNotificationPayload> | null = null;

const inMemoryJobs: InMemoryIssueNotificationJob[] = [];

function getRedisQueue(): Queue<IssueCreatedNotificationPayload> {
  if (!issueNotificationQueue) {
    issueNotificationQueue = new Queue<IssueCreatedNotificationPayload>(ISSUE_NOTIFICATION_QUEUE_NAME, {
      connection: getRedisConnectionOptions(),
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: "exponential",
          delay: 1000
        },
        removeOnComplete: true,
        removeOnFail: false
      }
    });
  }

  return issueNotificationQueue;
}

export async function clearRedisNotificationQueue(): Promise<void> {
  if (env.QUEUE_DRIVER !== "redis") {
    return;
  }

  const queue = getRedisQueue();
  await queue.obliterate({ force: true });
}

export async function enqueueIssueCreatedNotification(
  payload: IssueCreatedNotificationPayload
): Promise<NotificationEnqueueResult> {
  if (env.QUEUE_DRIVER === "memory") {
    const jobId = `mem-${Date.now()}-${inMemoryJobs.length + 1}`;
    inMemoryJobs.push({ ...payload, jobId });
    return { jobId, driver: "memory" };
  }

  const queue = getRedisQueue();
  const job = await queue.add("issue.created", payload, {
    jobId: `issue-created-${payload.issueId}`
  });

  return {
    jobId: String(job.id),
    driver: "redis"
  };
}

export function getInMemoryNotificationJobs(): InMemoryIssueNotificationJob[] {
  return [...inMemoryJobs];
}

export function clearInMemoryNotificationJobs(): void {
  inMemoryJobs.length = 0;
}

export async function closeNotificationQueue(): Promise<void> {
  if (issueNotificationQueue) {
    await issueNotificationQueue.close();
    issueNotificationQueue = null;
  }
}
