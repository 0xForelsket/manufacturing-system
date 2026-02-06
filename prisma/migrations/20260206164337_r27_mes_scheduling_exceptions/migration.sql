-- CreateEnum
CREATE TYPE "MesExceptionStatus" AS ENUM ('open', 'acknowledged', 'resolved');

-- AlterTable
ALTER TABLE "WorkOrder" ADD COLUMN     "dueAt" TIMESTAMP(3),
ADD COLUMN     "plannedDurationMinutes" INTEGER,
ADD COLUMN     "priority" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN     "scheduledEndAt" TIMESTAMP(3),
ADD COLUMN     "schedulerNote" TEXT;

-- CreateTable
CREATE TABLE "MesException" (
    "id" TEXT NOT NULL,
    "line" TEXT NOT NULL,
    "machineId" TEXT,
    "workOrderId" TEXT,
    "type" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "status" "MesExceptionStatus" NOT NULL DEFAULT 'open',
    "raisedByUserId" TEXT NOT NULL,
    "acknowledgedByUserId" TEXT,
    "acknowledgedAt" TIMESTAMP(3),
    "acknowledgementNote" TEXT,
    "resolvedByUserId" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "resolutionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MesException_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MesException_line_status_createdAt_idx" ON "MesException"("line", "status", "createdAt");

-- CreateIndex
CREATE INDEX "MesException_machineId_status_idx" ON "MesException"("machineId", "status");

-- CreateIndex
CREATE INDEX "MesException_workOrderId_status_idx" ON "MesException"("workOrderId", "status");

-- CreateIndex
CREATE INDEX "MesException_raisedByUserId_createdAt_idx" ON "MesException"("raisedByUserId", "createdAt");

-- CreateIndex
CREATE INDEX "MesException_acknowledgedByUserId_acknowledgedAt_idx" ON "MesException"("acknowledgedByUserId", "acknowledgedAt");

-- CreateIndex
CREATE INDEX "MesException_resolvedByUserId_resolvedAt_idx" ON "MesException"("resolvedByUserId", "resolvedAt");

-- CreateIndex
CREATE INDEX "WorkOrder_line_status_priority_scheduledStartAt_idx" ON "WorkOrder"("line", "status", "priority", "scheduledStartAt");

-- CreateIndex
CREATE INDEX "WorkOrder_line_status_dueAt_idx" ON "WorkOrder"("line", "status", "dueAt");

-- AddForeignKey
ALTER TABLE "MesException" ADD CONSTRAINT "MesException_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MesException" ADD CONSTRAINT "MesException_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "WorkOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MesException" ADD CONSTRAINT "MesException_raisedByUserId_fkey" FOREIGN KEY ("raisedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MesException" ADD CONSTRAINT "MesException_acknowledgedByUserId_fkey" FOREIGN KEY ("acknowledgedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MesException" ADD CONSTRAINT "MesException_resolvedByUserId_fkey" FOREIGN KEY ("resolvedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
