-- CreateEnum
CREATE TYPE "HuddleCardStatus" AS ENUM ('open', 'in_progress', 'blocked', 'done');

-- CreateTable
CREATE TABLE "HuddleCard" (
    "id" TEXT NOT NULL,
    "line" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "status" "HuddleCardStatus" NOT NULL DEFAULT 'open',
    "ownerUserId" TEXT,
    "dueAt" TIMESTAMP(3),
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HuddleCard_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "HuddleCard_line_status_dueAt_idx" ON "HuddleCard"("line", "status", "dueAt");

-- CreateIndex
CREATE INDEX "HuddleCard_ownerUserId_status_idx" ON "HuddleCard"("ownerUserId", "status");

-- CreateIndex
CREATE INDEX "HuddleCard_createdByUserId_createdAt_idx" ON "HuddleCard"("createdByUserId", "createdAt");

-- AddForeignKey
ALTER TABLE "HuddleCard" ADD CONSTRAINT "HuddleCard_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HuddleCard" ADD CONSTRAINT "HuddleCard_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

