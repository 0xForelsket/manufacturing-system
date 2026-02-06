-- CreateEnum
CREATE TYPE "WorkerRuntimeStatus" AS ENUM ('starting', 'healthy', 'error', 'stopped');

-- CreateTable
CREATE TABLE "WorkerHeartbeat" (
    "id" TEXT NOT NULL,
    "workerName" TEXT NOT NULL,
    "status" "WorkerRuntimeStatus" NOT NULL,
    "intervalSeconds" INTEGER NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "lastHeartbeatAt" TIMESTAMP(3) NOT NULL,
    "lastSuccessAt" TIMESTAMP(3),
    "lastErrorAt" TIMESTAMP(3),
    "lastErrorMessage" TEXT,
    "lastCycleDurationMs" INTEGER,
    "lastScanned" INTEGER,
    "lastEscalated" INTEGER,
    "totalCycles" INTEGER NOT NULL DEFAULT 0,
    "totalEscalated" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkerHeartbeat_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WorkerHeartbeat_workerName_key" ON "WorkerHeartbeat"("workerName");

-- CreateIndex
CREATE INDEX "WorkerHeartbeat_status_lastHeartbeatAt_idx" ON "WorkerHeartbeat"("status", "lastHeartbeatAt");

-- CreateIndex
CREATE INDEX "WorkerHeartbeat_workerName_updatedAt_idx" ON "WorkerHeartbeat"("workerName", "updatedAt");
