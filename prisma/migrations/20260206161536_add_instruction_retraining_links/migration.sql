-- AlterTable
ALTER TABLE "Skill" ADD COLUMN     "retrainingOnPublish" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "sourceInstructionId" TEXT;

-- AlterTable
ALTER TABLE "SkillAssignment" ADD COLUMN     "triggeredByInstructionVersionId" TEXT;

-- CreateIndex
CREATE INDEX "Skill_sourceInstructionId_line_active_idx" ON "Skill"("sourceInstructionId", "line", "active");

-- CreateIndex
CREATE UNIQUE INDEX "Skill_sourceInstructionId_key" ON "Skill"("sourceInstructionId");

-- CreateIndex
CREATE INDEX "SkillAssignment_triggeredByInstructionVersionId_idx" ON "SkillAssignment"("triggeredByInstructionVersionId");

-- CreateIndex
CREATE UNIQUE INDEX "SkillAssignment_skillId_assigneeUserId_triggeredByInstructi_key" ON "SkillAssignment"("skillId", "assigneeUserId", "triggeredByInstructionVersionId");

-- AddForeignKey
ALTER TABLE "Skill" ADD CONSTRAINT "Skill_sourceInstructionId_fkey" FOREIGN KEY ("sourceInstructionId") REFERENCES "WorkInstruction"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SkillAssignment" ADD CONSTRAINT "SkillAssignment_triggeredByInstructionVersionId_fkey" FOREIGN KEY ("triggeredByInstructionVersionId") REFERENCES "InstructionVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

