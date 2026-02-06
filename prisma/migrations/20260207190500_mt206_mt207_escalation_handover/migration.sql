-- CreateEnum
CREATE TYPE "ShiftHandoverStatus" AS ENUM ('draft', 'signed_off');

-- AlterTable
ALTER TABLE "MesException" ADD COLUMN     "ackDueAt" TIMESTAMP(3),
ADD COLUMN     "escalationLevel" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "lastEscalatedAt" TIMESTAMP(3),
ADD COLUMN     "resolveDueAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "ExceptionEscalationPolicy" (
    "id" TEXT NOT NULL,
    "line" TEXT NOT NULL,
    "acknowledgeWithinMinutes" INTEGER NOT NULL DEFAULT 30,
    "resolveWithinMinutes" INTEGER NOT NULL DEFAULT 240,
    "escalationIntervalMinutes" INTEGER NOT NULL DEFAULT 30,
    "escalationRoles" JSONB NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdByUserId" TEXT NOT NULL,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExceptionEscalationPolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExceptionEscalationEvent" (
    "id" TEXT NOT NULL,
    "exceptionId" TEXT NOT NULL,
    "policyId" TEXT,
    "line" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "escalationLevel" INTEGER NOT NULL,
    "escalatedToRole" TEXT NOT NULL,
    "dueAt" TIMESTAMP(3),
    "metadata" JSONB,
    "triggeredByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExceptionEscalationEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShiftHandover" (
    "id" TEXT NOT NULL,
    "line" TEXT NOT NULL,
    "shiftCode" TEXT NOT NULL,
    "status" "ShiftHandoverStatus" NOT NULL DEFAULT 'draft',
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3) NOT NULL,
    "summary" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "signedOffByUserId" TEXT,
    "signedOffAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShiftHandover_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShiftHandoverEntry" (
    "id" TEXT NOT NULL,
    "handoverId" TEXT NOT NULL,
    "line" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "priority" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "details" TEXT,
    "exceptionId" TEXT,
    "carriedForward" BOOLEAN NOT NULL DEFAULT false,
    "resolved" BOOLEAN NOT NULL DEFAULT false,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShiftHandoverEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ExceptionEscalationPolicy_line_key" ON "ExceptionEscalationPolicy"("line");

-- CreateIndex
CREATE INDEX "ExceptionEscalationPolicy_line_active_idx" ON "ExceptionEscalationPolicy"("line", "active");

-- CreateIndex
CREATE INDEX "ExceptionEscalationPolicy_createdByUserId_createdAt_idx" ON "ExceptionEscalationPolicy"("createdByUserId", "createdAt");

-- CreateIndex
CREATE INDEX "ExceptionEscalationPolicy_updatedByUserId_updatedAt_idx" ON "ExceptionEscalationPolicy"("updatedByUserId", "updatedAt");

-- CreateIndex
CREATE INDEX "ExceptionEscalationEvent_line_createdAt_idx" ON "ExceptionEscalationEvent"("line", "createdAt");

-- CreateIndex
CREATE INDEX "ExceptionEscalationEvent_exceptionId_createdAt_idx" ON "ExceptionEscalationEvent"("exceptionId", "createdAt");

-- CreateIndex
CREATE INDEX "ExceptionEscalationEvent_policyId_createdAt_idx" ON "ExceptionEscalationEvent"("policyId", "createdAt");

-- CreateIndex
CREATE INDEX "ExceptionEscalationEvent_triggeredByUserId_createdAt_idx" ON "ExceptionEscalationEvent"("triggeredByUserId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ExceptionEscalationEvent_exceptionId_escalationLevel_key" ON "ExceptionEscalationEvent"("exceptionId", "escalationLevel");

-- CreateIndex
CREATE INDEX "ShiftHandover_line_status_startedAt_idx" ON "ShiftHandover"("line", "status", "startedAt");

-- CreateIndex
CREATE INDEX "ShiftHandover_line_startedAt_endedAt_idx" ON "ShiftHandover"("line", "startedAt", "endedAt");

-- CreateIndex
CREATE INDEX "ShiftHandover_createdByUserId_createdAt_idx" ON "ShiftHandover"("createdByUserId", "createdAt");

-- CreateIndex
CREATE INDEX "ShiftHandover_signedOffByUserId_signedOffAt_idx" ON "ShiftHandover"("signedOffByUserId", "signedOffAt");

-- CreateIndex
CREATE INDEX "ShiftHandoverEntry_handoverId_createdAt_idx" ON "ShiftHandoverEntry"("handoverId", "createdAt");

-- CreateIndex
CREATE INDEX "ShiftHandoverEntry_line_createdAt_idx" ON "ShiftHandoverEntry"("line", "createdAt");

-- CreateIndex
CREATE INDEX "ShiftHandoverEntry_exceptionId_createdAt_idx" ON "ShiftHandoverEntry"("exceptionId", "createdAt");

-- CreateIndex
CREATE INDEX "ShiftHandoverEntry_createdByUserId_createdAt_idx" ON "ShiftHandoverEntry"("createdByUserId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ShiftHandoverEntry_handoverId_exceptionId_key" ON "ShiftHandoverEntry"("handoverId", "exceptionId");

-- CreateIndex
CREATE INDEX "MesException_line_status_ackDueAt_idx" ON "MesException"("line", "status", "ackDueAt");

-- CreateIndex
CREATE INDEX "MesException_line_status_resolveDueAt_idx" ON "MesException"("line", "status", "resolveDueAt");

-- AddForeignKey
ALTER TABLE "ExceptionEscalationPolicy" ADD CONSTRAINT "ExceptionEscalationPolicy_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionEscalationPolicy" ADD CONSTRAINT "ExceptionEscalationPolicy_updatedByUserId_fkey" FOREIGN KEY ("updatedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionEscalationEvent" ADD CONSTRAINT "ExceptionEscalationEvent_exceptionId_fkey" FOREIGN KEY ("exceptionId") REFERENCES "MesException"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionEscalationEvent" ADD CONSTRAINT "ExceptionEscalationEvent_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "ExceptionEscalationPolicy"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExceptionEscalationEvent" ADD CONSTRAINT "ExceptionEscalationEvent_triggeredByUserId_fkey" FOREIGN KEY ("triggeredByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShiftHandover" ADD CONSTRAINT "ShiftHandover_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShiftHandover" ADD CONSTRAINT "ShiftHandover_signedOffByUserId_fkey" FOREIGN KEY ("signedOffByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShiftHandoverEntry" ADD CONSTRAINT "ShiftHandoverEntry_handoverId_fkey" FOREIGN KEY ("handoverId") REFERENCES "ShiftHandover"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShiftHandoverEntry" ADD CONSTRAINT "ShiftHandoverEntry_exceptionId_fkey" FOREIGN KEY ("exceptionId") REFERENCES "MesException"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShiftHandoverEntry" ADD CONSTRAINT "ShiftHandoverEntry_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

