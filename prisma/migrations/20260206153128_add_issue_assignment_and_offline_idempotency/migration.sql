-- AlterTable
ALTER TABLE "FormSubmission" ADD COLUMN     "operationId" TEXT;

-- AlterTable
ALTER TABLE "Issue" ADD COLUMN     "assignedToUserId" TEXT,
ADD COLUMN     "operationId" TEXT,
ADD COLUMN     "resolvedAt" TIMESTAMP(3),
ADD COLUMN     "resolvedByUserId" TEXT,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateTable
CREATE TABLE "IssueAssignment" (
    "id" TEXT NOT NULL,
    "issueId" TEXT NOT NULL,
    "assignedToUserId" TEXT NOT NULL,
    "assignedByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IssueAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IssueStatusHistory" (
    "id" TEXT NOT NULL,
    "issueId" TEXT NOT NULL,
    "fromStatus" "IssueStatus",
    "toStatus" "IssueStatus" NOT NULL,
    "changedByUserId" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IssueStatusHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "IssueAssignment_issueId_createdAt_idx" ON "IssueAssignment"("issueId", "createdAt");

-- CreateIndex
CREATE INDEX "IssueAssignment_assignedToUserId_idx" ON "IssueAssignment"("assignedToUserId");

-- CreateIndex
CREATE INDEX "IssueAssignment_assignedByUserId_idx" ON "IssueAssignment"("assignedByUserId");

-- CreateIndex
CREATE INDEX "IssueStatusHistory_issueId_createdAt_idx" ON "IssueStatusHistory"("issueId", "createdAt");

-- CreateIndex
CREATE INDEX "IssueStatusHistory_changedByUserId_idx" ON "IssueStatusHistory"("changedByUserId");

-- CreateIndex
CREATE UNIQUE INDEX "FormSubmission_operationId_key" ON "FormSubmission"("operationId");

-- CreateIndex
CREATE UNIQUE INDEX "Issue_operationId_key" ON "Issue"("operationId");

-- CreateIndex
CREATE INDEX "Issue_assignedToUserId_idx" ON "Issue"("assignedToUserId");

-- CreateIndex
CREATE INDEX "Issue_resolvedByUserId_idx" ON "Issue"("resolvedByUserId");

-- AddForeignKey
ALTER TABLE "Issue" ADD CONSTRAINT "Issue_assignedToUserId_fkey" FOREIGN KEY ("assignedToUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Issue" ADD CONSTRAINT "Issue_resolvedByUserId_fkey" FOREIGN KEY ("resolvedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IssueAssignment" ADD CONSTRAINT "IssueAssignment_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES "Issue"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IssueAssignment" ADD CONSTRAINT "IssueAssignment_assignedToUserId_fkey" FOREIGN KEY ("assignedToUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IssueAssignment" ADD CONSTRAINT "IssueAssignment_assignedByUserId_fkey" FOREIGN KEY ("assignedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IssueStatusHistory" ADD CONSTRAINT "IssueStatusHistory_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES "Issue"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IssueStatusHistory" ADD CONSTRAINT "IssueStatusHistory_changedByUserId_fkey" FOREIGN KEY ("changedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Align with Prisma @updatedAt semantics (no persistent DB-side default after backfill)
ALTER TABLE "Issue" ALTER COLUMN "updatedAt" DROP DEFAULT;
