-- AlterTable
ALTER TABLE "InstructionVersion" ADD COLUMN     "changeSummary" TEXT;

-- AlterTable
ALTER TABLE "MesException" ADD COLUMN     "ownerUserId" TEXT,
ADD COLUMN     "snoozeReason" TEXT,
ADD COLUMN     "snoozedUntil" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "ShiftHandover" ADD COLUMN     "sourceTemplateId" TEXT;

-- CreateTable
CREATE TABLE "ShiftHandoverTemplate" (
    "id" TEXT NOT NULL,
    "line" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "shiftCode" TEXT NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "summaryTemplate" TEXT,
    "entryTemplates" JSONB,
    "createdByUserId" TEXT NOT NULL,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShiftHandoverTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MesPlannerTemplate" (
    "id" TEXT NOT NULL,
    "line" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "scheduleDefaults" JSONB NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MesPlannerTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserPreference" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "line" TEXT NOT NULL,
    "namespace" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserPreference_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ShiftHandoverTemplate_line_shiftCode_createdAt_idx" ON "ShiftHandoverTemplate"("line", "shiftCode", "createdAt");

-- CreateIndex
CREATE INDEX "ShiftHandoverTemplate_createdByUserId_createdAt_idx" ON "ShiftHandoverTemplate"("createdByUserId", "createdAt");

-- CreateIndex
CREATE INDEX "ShiftHandoverTemplate_updatedByUserId_updatedAt_idx" ON "ShiftHandoverTemplate"("updatedByUserId", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ShiftHandoverTemplate_line_name_key" ON "ShiftHandoverTemplate"("line", "name");

-- CreateIndex
CREATE INDEX "MesPlannerTemplate_line_createdAt_idx" ON "MesPlannerTemplate"("line", "createdAt");

-- CreateIndex
CREATE INDEX "MesPlannerTemplate_createdByUserId_createdAt_idx" ON "MesPlannerTemplate"("createdByUserId", "createdAt");

-- CreateIndex
CREATE INDEX "MesPlannerTemplate_updatedByUserId_updatedAt_idx" ON "MesPlannerTemplate"("updatedByUserId", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "MesPlannerTemplate_line_name_key" ON "MesPlannerTemplate"("line", "name");

-- CreateIndex
CREATE INDEX "UserPreference_line_namespace_idx" ON "UserPreference"("line", "namespace");

-- CreateIndex
CREATE INDEX "UserPreference_userId_updatedAt_idx" ON "UserPreference"("userId", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "UserPreference_userId_line_namespace_key" ON "UserPreference"("userId", "line", "namespace");

-- CreateIndex
CREATE INDEX "MesException_ownerUserId_status_updatedAt_idx" ON "MesException"("ownerUserId", "status", "updatedAt");

-- CreateIndex
CREATE INDEX "MesException_line_ownerUserId_status_updatedAt_idx" ON "MesException"("line", "ownerUserId", "status", "updatedAt");

-- CreateIndex
CREATE INDEX "MesException_line_snoozedUntil_status_idx" ON "MesException"("line", "snoozedUntil", "status");

-- CreateIndex
CREATE INDEX "ShiftHandover_sourceTemplateId_createdAt_idx" ON "ShiftHandover"("sourceTemplateId", "createdAt");

-- AddForeignKey
ALTER TABLE "MesException" ADD CONSTRAINT "MesException_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShiftHandover" ADD CONSTRAINT "ShiftHandover_sourceTemplateId_fkey" FOREIGN KEY ("sourceTemplateId") REFERENCES "ShiftHandoverTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShiftHandoverTemplate" ADD CONSTRAINT "ShiftHandoverTemplate_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShiftHandoverTemplate" ADD CONSTRAINT "ShiftHandoverTemplate_updatedByUserId_fkey" FOREIGN KEY ("updatedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MesPlannerTemplate" ADD CONSTRAINT "MesPlannerTemplate_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MesPlannerTemplate" ADD CONSTRAINT "MesPlannerTemplate_updatedByUserId_fkey" FOREIGN KEY ("updatedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserPreference" ADD CONSTRAINT "UserPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
