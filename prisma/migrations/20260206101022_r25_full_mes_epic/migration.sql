-- CreateEnum
CREATE TYPE "WorkOrderStatus" AS ENUM ('planned', 'in_progress', 'completed', 'cancelled');

-- CreateEnum
CREATE TYPE "WorkOrderOperationStatus" AS ENUM ('planned', 'in_progress', 'completed', 'skipped');

-- CreateEnum
CREATE TYPE "ProductionEventType" AS ENUM ('good_count', 'scrap_count', 'hold', 'release', 'note');

-- CreateEnum
CREATE TYPE "NonconformanceStatus" AS ENUM ('open', 'contained', 'resolved', 'closed');

-- CreateEnum
CREATE TYPE "QualityCheckResult" AS ENUM ('pass', 'fail', 'hold');

-- CreateEnum
CREATE TYPE "IntegrationSyncStatus" AS ENUM ('queued', 'processing', 'completed', 'failed');

-- CreateTable
CREATE TABLE "WorkOrder" (
    "id" TEXT NOT NULL,
    "line" TEXT NOT NULL,
    "machineId" TEXT,
    "orderCode" TEXT NOT NULL,
    "partNumber" TEXT NOT NULL,
    "description" TEXT,
    "targetQuantity" INTEGER NOT NULL,
    "producedQuantity" INTEGER NOT NULL DEFAULT 0,
    "scrapQuantity" INTEGER NOT NULL DEFAULT 0,
    "status" "WorkOrderStatus" NOT NULL DEFAULT 'planned',
    "scheduledStartAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "startedByUserId" TEXT,
    "completedAt" TIMESTAMP(3),
    "completedByUserId" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkOrderOperation" (
    "id" TEXT NOT NULL,
    "workOrderId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" "WorkOrderOperationStatus" NOT NULL DEFAULT 'planned',
    "assignedUserId" TEXT,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkOrderOperation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductionEvent" (
    "id" TEXT NOT NULL,
    "workOrderId" TEXT NOT NULL,
    "line" TEXT NOT NULL,
    "machineId" TEXT,
    "actorUserId" TEXT NOT NULL,
    "type" "ProductionEventType" NOT NULL,
    "quantity" INTEGER,
    "note" TEXT,
    "metadata" JSONB,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductionEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DowntimeEvent" (
    "id" TEXT NOT NULL,
    "workOrderId" TEXT,
    "line" TEXT NOT NULL,
    "machineId" TEXT,
    "reasonCode" TEXT NOT NULL,
    "comment" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DowntimeEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Nonconformance" (
    "id" TEXT NOT NULL,
    "line" TEXT NOT NULL,
    "machineId" TEXT,
    "workOrderId" TEXT,
    "lotId" TEXT,
    "category" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "status" "NonconformanceStatus" NOT NULL DEFAULT 'open',
    "description" TEXT NOT NULL,
    "disposition" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "resolvedByUserId" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Nonconformance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QualityCheck" (
    "id" TEXT NOT NULL,
    "line" TEXT NOT NULL,
    "machineId" TEXT,
    "workOrderId" TEXT,
    "checkpoint" TEXT NOT NULL,
    "result" "QualityCheckResult" NOT NULL,
    "measuredValue" DOUBLE PRECISION,
    "measuredUnit" TEXT,
    "note" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QualityCheck_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MaterialLot" (
    "id" TEXT NOT NULL,
    "lotCode" TEXT NOT NULL,
    "partNumber" TEXT NOT NULL,
    "line" TEXT NOT NULL,
    "supplier" TEXT,
    "quantityReceived" INTEGER NOT NULL,
    "quantityRemaining" INTEGER NOT NULL,
    "receivedByUserId" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MaterialLot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LotConsumption" (
    "id" TEXT NOT NULL,
    "lotId" TEXT NOT NULL,
    "workOrderId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "consumedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LotConsumption_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IntegrationSyncJob" (
    "id" TEXT NOT NULL,
    "line" TEXT NOT NULL,
    "system" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "status" "IntegrationSyncStatus" NOT NULL DEFAULT 'queued',
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "workOrderId" TEXT,
    "payload" JSONB,
    "lastError" TEXT,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "nextRetryAt" TIMESTAMP(3),
    "triggeredByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IntegrationSyncJob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WorkOrder_orderCode_key" ON "WorkOrder"("orderCode");

-- CreateIndex
CREATE INDEX "WorkOrder_line_status_scheduledStartAt_idx" ON "WorkOrder"("line", "status", "scheduledStartAt");

-- CreateIndex
CREATE INDEX "WorkOrder_machineId_status_idx" ON "WorkOrder"("machineId", "status");

-- CreateIndex
CREATE INDEX "WorkOrder_createdByUserId_createdAt_idx" ON "WorkOrder"("createdByUserId", "createdAt");

-- CreateIndex
CREATE INDEX "WorkOrderOperation_workOrderId_status_idx" ON "WorkOrderOperation"("workOrderId", "status");

-- CreateIndex
CREATE INDEX "WorkOrderOperation_assignedUserId_status_idx" ON "WorkOrderOperation"("assignedUserId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "WorkOrderOperation_workOrderId_sequence_key" ON "WorkOrderOperation"("workOrderId", "sequence");

-- CreateIndex
CREATE INDEX "ProductionEvent_workOrderId_occurredAt_idx" ON "ProductionEvent"("workOrderId", "occurredAt");

-- CreateIndex
CREATE INDEX "ProductionEvent_line_occurredAt_idx" ON "ProductionEvent"("line", "occurredAt");

-- CreateIndex
CREATE INDEX "ProductionEvent_machineId_occurredAt_idx" ON "ProductionEvent"("machineId", "occurredAt");

-- CreateIndex
CREATE INDEX "ProductionEvent_actorUserId_occurredAt_idx" ON "ProductionEvent"("actorUserId", "occurredAt");

-- CreateIndex
CREATE INDEX "DowntimeEvent_line_startedAt_idx" ON "DowntimeEvent"("line", "startedAt");

-- CreateIndex
CREATE INDEX "DowntimeEvent_machineId_startedAt_idx" ON "DowntimeEvent"("machineId", "startedAt");

-- CreateIndex
CREATE INDEX "DowntimeEvent_workOrderId_startedAt_idx" ON "DowntimeEvent"("workOrderId", "startedAt");

-- CreateIndex
CREATE INDEX "DowntimeEvent_createdByUserId_createdAt_idx" ON "DowntimeEvent"("createdByUserId", "createdAt");

-- CreateIndex
CREATE INDEX "Nonconformance_line_status_createdAt_idx" ON "Nonconformance"("line", "status", "createdAt");

-- CreateIndex
CREATE INDEX "Nonconformance_machineId_status_idx" ON "Nonconformance"("machineId", "status");

-- CreateIndex
CREATE INDEX "Nonconformance_workOrderId_status_idx" ON "Nonconformance"("workOrderId", "status");

-- CreateIndex
CREATE INDEX "Nonconformance_lotId_status_idx" ON "Nonconformance"("lotId", "status");

-- CreateIndex
CREATE INDEX "Nonconformance_createdByUserId_createdAt_idx" ON "Nonconformance"("createdByUserId", "createdAt");

-- CreateIndex
CREATE INDEX "Nonconformance_resolvedByUserId_resolvedAt_idx" ON "Nonconformance"("resolvedByUserId", "resolvedAt");

-- CreateIndex
CREATE INDEX "QualityCheck_line_checkedAt_idx" ON "QualityCheck"("line", "checkedAt");

-- CreateIndex
CREATE INDEX "QualityCheck_machineId_checkedAt_idx" ON "QualityCheck"("machineId", "checkedAt");

-- CreateIndex
CREATE INDEX "QualityCheck_workOrderId_checkedAt_idx" ON "QualityCheck"("workOrderId", "checkedAt");

-- CreateIndex
CREATE INDEX "QualityCheck_createdByUserId_checkedAt_idx" ON "QualityCheck"("createdByUserId", "checkedAt");

-- CreateIndex
CREATE UNIQUE INDEX "MaterialLot_lotCode_key" ON "MaterialLot"("lotCode");

-- CreateIndex
CREATE INDEX "MaterialLot_line_receivedAt_idx" ON "MaterialLot"("line", "receivedAt");

-- CreateIndex
CREATE INDEX "MaterialLot_partNumber_receivedAt_idx" ON "MaterialLot"("partNumber", "receivedAt");

-- CreateIndex
CREATE INDEX "MaterialLot_receivedByUserId_receivedAt_idx" ON "MaterialLot"("receivedByUserId", "receivedAt");

-- CreateIndex
CREATE INDEX "LotConsumption_lotId_consumedAt_idx" ON "LotConsumption"("lotId", "consumedAt");

-- CreateIndex
CREATE INDEX "LotConsumption_workOrderId_consumedAt_idx" ON "LotConsumption"("workOrderId", "consumedAt");

-- CreateIndex
CREATE INDEX "LotConsumption_actorUserId_consumedAt_idx" ON "LotConsumption"("actorUserId", "consumedAt");

-- CreateIndex
CREATE INDEX "IntegrationSyncJob_line_status_createdAt_idx" ON "IntegrationSyncJob"("line", "status", "createdAt");

-- CreateIndex
CREATE INDEX "IntegrationSyncJob_status_nextRetryAt_idx" ON "IntegrationSyncJob"("status", "nextRetryAt");

-- CreateIndex
CREATE INDEX "IntegrationSyncJob_system_status_createdAt_idx" ON "IntegrationSyncJob"("system", "status", "createdAt");

-- CreateIndex
CREATE INDEX "IntegrationSyncJob_entityType_entityId_createdAt_idx" ON "IntegrationSyncJob"("entityType", "entityId", "createdAt");

-- CreateIndex
CREATE INDEX "IntegrationSyncJob_workOrderId_createdAt_idx" ON "IntegrationSyncJob"("workOrderId", "createdAt");

-- CreateIndex
CREATE INDEX "IntegrationSyncJob_triggeredByUserId_createdAt_idx" ON "IntegrationSyncJob"("triggeredByUserId", "createdAt");

-- AddForeignKey
ALTER TABLE "WorkOrder" ADD CONSTRAINT "WorkOrder_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkOrder" ADD CONSTRAINT "WorkOrder_startedByUserId_fkey" FOREIGN KEY ("startedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkOrder" ADD CONSTRAINT "WorkOrder_completedByUserId_fkey" FOREIGN KEY ("completedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkOrder" ADD CONSTRAINT "WorkOrder_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkOrderOperation" ADD CONSTRAINT "WorkOrderOperation_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "WorkOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkOrderOperation" ADD CONSTRAINT "WorkOrderOperation_assignedUserId_fkey" FOREIGN KEY ("assignedUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionEvent" ADD CONSTRAINT "ProductionEvent_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "WorkOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionEvent" ADD CONSTRAINT "ProductionEvent_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionEvent" ADD CONSTRAINT "ProductionEvent_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DowntimeEvent" ADD CONSTRAINT "DowntimeEvent_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "WorkOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DowntimeEvent" ADD CONSTRAINT "DowntimeEvent_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DowntimeEvent" ADD CONSTRAINT "DowntimeEvent_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Nonconformance" ADD CONSTRAINT "Nonconformance_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Nonconformance" ADD CONSTRAINT "Nonconformance_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "WorkOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Nonconformance" ADD CONSTRAINT "Nonconformance_lotId_fkey" FOREIGN KEY ("lotId") REFERENCES "MaterialLot"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Nonconformance" ADD CONSTRAINT "Nonconformance_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Nonconformance" ADD CONSTRAINT "Nonconformance_resolvedByUserId_fkey" FOREIGN KEY ("resolvedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QualityCheck" ADD CONSTRAINT "QualityCheck_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QualityCheck" ADD CONSTRAINT "QualityCheck_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "WorkOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QualityCheck" ADD CONSTRAINT "QualityCheck_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaterialLot" ADD CONSTRAINT "MaterialLot_receivedByUserId_fkey" FOREIGN KEY ("receivedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LotConsumption" ADD CONSTRAINT "LotConsumption_lotId_fkey" FOREIGN KEY ("lotId") REFERENCES "MaterialLot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LotConsumption" ADD CONSTRAINT "LotConsumption_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "WorkOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LotConsumption" ADD CONSTRAINT "LotConsumption_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntegrationSyncJob" ADD CONSTRAINT "IntegrationSyncJob_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "WorkOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntegrationSyncJob" ADD CONSTRAINT "IntegrationSyncJob_triggeredByUserId_fkey" FOREIGN KEY ("triggeredByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
