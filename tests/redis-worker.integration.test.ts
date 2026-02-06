import { randomUUID } from "node:crypto";
import { describe, expect, it, afterAll, beforeAll } from "vitest";
import {
  clearRedisNotificationQueue,
  closeNotificationQueue,
  enqueueIssueCreatedNotification
} from "../src/services/notification-queue.js";
import { createIssueNotificationWorker } from "../src/workers/issue-notification-worker.js";

const redisIntegrationEnabled = process.env.REDIS_INTEGRATION === "1";
const describeRedis = redisIntegrationEnabled ? describe : describe.skip;

describeRedis("Redis worker integration", () => {
  const processedIssueIds = new Set<string>();
  const processedPromiseMap = new Map<string, () => void>();
  let worker: ReturnType<typeof createIssueNotificationWorker> | null = null;

  beforeAll(async () => {
    await clearRedisNotificationQueue();

    worker = createIssueNotificationWorker(async (job) => {
      processedIssueIds.add(job.data.issueId);
      const resolver = processedPromiseMap.get(job.data.issueId);
      if (resolver) {
        resolver();
      }
    });
  });

  afterAll(async () => {
    if (worker) {
      await worker.close();
    }
    await closeNotificationQueue();
    await clearRedisNotificationQueue();
  });

  it("consumes issue.created notification jobs", async () => {
    const issueId = `redis-integration-${randomUUID()}`;

    const processed = new Promise<void>((resolve) => {
      processedPromiseMap.set(issueId, resolve);
    });

    const enqueue = await enqueueIssueCreatedNotification({
      issueId,
      reporterUserId: "integration-user",
      machineId: "M-100",
      category: "safety",
      priority: "high",
      createdAt: new Date().toISOString()
    });

    expect(enqueue.driver).toBe("redis");
    expect(enqueue.jobId.startsWith("issue-created-")).toBe(true);

    await Promise.race([
      processed,
      new Promise<void>((_, reject) => {
        setTimeout(() => reject(new Error("Worker did not process job in time")), 8000);
      })
    ]);

    expect(processedIssueIds.has(issueId)).toBe(true);
  });
});
