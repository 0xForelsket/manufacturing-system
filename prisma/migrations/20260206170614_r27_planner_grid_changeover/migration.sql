-- CreateEnum
CREATE TYPE "ChangeoverRunStatus" AS ENUM ('planned', 'in_progress', 'completed', 'cancelled');

-- CreateTable
CREATE TABLE "ChangeoverStandard" (
    "id" TEXT NOT NULL,
    "line" TEXT NOT NULL,
    "machineId" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "expectedMinutes" INTEGER NOT NULL,
    "steps" JSONB,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChangeoverStandard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChangeoverRun" (
    "id" TEXT NOT NULL,
    "line" TEXT NOT NULL,
    "machineId" TEXT,
    "workOrderId" TEXT,
    "standardId" TEXT,
    "status" "ChangeoverRunStatus" NOT NULL DEFAULT 'planned',
    "plannedStartAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "expectedMinutes" INTEGER NOT NULL,
    "actualMinutes" INTEGER,
    "setupLossMinutes" INTEGER,
    "note" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "closedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChangeoverRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ChangeoverStandard_line_active_createdAt_idx" ON "ChangeoverStandard"("line", "active", "createdAt");

-- CreateIndex
CREATE INDEX "ChangeoverStandard_machineId_active_idx" ON "ChangeoverStandard"("machineId", "active");

-- CreateIndex
CREATE INDEX "ChangeoverStandard_createdByUserId_createdAt_idx" ON "ChangeoverStandard"("createdByUserId", "createdAt");

-- CreateIndex
CREATE INDEX "ChangeoverRun_line_status_plannedStartAt_idx" ON "ChangeoverRun"("line", "status", "plannedStartAt");

-- CreateIndex
CREATE INDEX "ChangeoverRun_machineId_status_plannedStartAt_idx" ON "ChangeoverRun"("machineId", "status", "plannedStartAt");

-- CreateIndex
CREATE INDEX "ChangeoverRun_workOrderId_status_idx" ON "ChangeoverRun"("workOrderId", "status");

-- CreateIndex
CREATE INDEX "ChangeoverRun_standardId_createdAt_idx" ON "ChangeoverRun"("standardId", "createdAt");

-- CreateIndex
CREATE INDEX "ChangeoverRun_createdByUserId_createdAt_idx" ON "ChangeoverRun"("createdByUserId", "createdAt");

-- CreateIndex
CREATE INDEX "ChangeoverRun_closedByUserId_updatedAt_idx" ON "ChangeoverRun"("closedByUserId", "updatedAt");

-- AddForeignKey
ALTER TABLE "ChangeoverStandard" ADD CONSTRAINT "ChangeoverStandard_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeoverStandard" ADD CONSTRAINT "ChangeoverStandard_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeoverRun" ADD CONSTRAINT "ChangeoverRun_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeoverRun" ADD CONSTRAINT "ChangeoverRun_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "WorkOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeoverRun" ADD CONSTRAINT "ChangeoverRun_standardId_fkey" FOREIGN KEY ("standardId") REFERENCES "ChangeoverStandard"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeoverRun" ADD CONSTRAINT "ChangeoverRun_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeoverRun" ADD CONSTRAINT "ChangeoverRun_closedByUserId_fkey" FOREIGN KEY ("closedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
