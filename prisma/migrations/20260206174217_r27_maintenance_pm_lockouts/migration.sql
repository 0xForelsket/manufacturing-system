-- CreateEnum
CREATE TYPE "MaintenanceWindowStatus" AS ENUM ('scheduled', 'completed', 'cancelled');

-- CreateEnum
CREATE TYPE "PmTaskStatus" AS ENUM ('open', 'in_progress', 'resolved', 'cancelled');

-- CreateTable
CREATE TABLE "MaintenanceWindow" (
    "id" TEXT NOT NULL,
    "line" TEXT NOT NULL,
    "machineId" TEXT,
    "title" TEXT NOT NULL,
    "reason" TEXT,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "status" "MaintenanceWindowStatus" NOT NULL DEFAULT 'scheduled',
    "createdByUserId" TEXT NOT NULL,
    "closedByUserId" TEXT,
    "closedAt" TIMESTAMP(3),
    "closureNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MaintenanceWindow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PmTask" (
    "id" TEXT NOT NULL,
    "line" TEXT NOT NULL,
    "machineId" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "dueAt" TIMESTAMP(3),
    "status" "PmTaskStatus" NOT NULL DEFAULT 'open',
    "lockPlanning" BOOLEAN NOT NULL DEFAULT true,
    "createdByUserId" TEXT NOT NULL,
    "resolvedByUserId" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "resolutionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PmTask_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MaintenanceWindow_line_status_startsAt_idx" ON "MaintenanceWindow"("line", "status", "startsAt");

-- CreateIndex
CREATE INDEX "MaintenanceWindow_machineId_status_startsAt_idx" ON "MaintenanceWindow"("machineId", "status", "startsAt");

-- CreateIndex
CREATE INDEX "MaintenanceWindow_createdByUserId_createdAt_idx" ON "MaintenanceWindow"("createdByUserId", "createdAt");

-- CreateIndex
CREATE INDEX "MaintenanceWindow_closedByUserId_closedAt_idx" ON "MaintenanceWindow"("closedByUserId", "closedAt");

-- CreateIndex
CREATE INDEX "PmTask_line_status_dueAt_idx" ON "PmTask"("line", "status", "dueAt");

-- CreateIndex
CREATE INDEX "PmTask_line_lockPlanning_status_idx" ON "PmTask"("line", "lockPlanning", "status");

-- CreateIndex
CREATE INDEX "PmTask_machineId_status_dueAt_idx" ON "PmTask"("machineId", "status", "dueAt");

-- CreateIndex
CREATE INDEX "PmTask_createdByUserId_createdAt_idx" ON "PmTask"("createdByUserId", "createdAt");

-- CreateIndex
CREATE INDEX "PmTask_resolvedByUserId_resolvedAt_idx" ON "PmTask"("resolvedByUserId", "resolvedAt");

-- AddForeignKey
ALTER TABLE "MaintenanceWindow" ADD CONSTRAINT "MaintenanceWindow_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenanceWindow" ADD CONSTRAINT "MaintenanceWindow_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenanceWindow" ADD CONSTRAINT "MaintenanceWindow_closedByUserId_fkey" FOREIGN KEY ("closedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PmTask" ADD CONSTRAINT "PmTask_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PmTask" ADD CONSTRAINT "PmTask_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PmTask" ADD CONSTRAINT "PmTask_resolvedByUserId_fkey" FOREIGN KEY ("resolvedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
