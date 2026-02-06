-- AlterTable
ALTER TABLE "FeedPost" ADD COLUMN     "operationId" TEXT;

-- AlterTable
ALTER TABLE "IssueStatusHistory" ADD COLUMN     "operationId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "FeedPost_operationId_key" ON "FeedPost"("operationId");

-- CreateIndex
CREATE UNIQUE INDEX "IssueStatusHistory_operationId_key" ON "IssueStatusHistory"("operationId");

