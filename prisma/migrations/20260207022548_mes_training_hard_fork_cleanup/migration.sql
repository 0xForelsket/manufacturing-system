-- DropForeignKey
ALTER TABLE "AssetCode" DROP CONSTRAINT "AssetCode_machineId_fkey";

-- DropForeignKey
ALTER TABLE "FeedPost" DROP CONSTRAINT "FeedPost_authorUserId_fkey";

-- DropForeignKey
ALTER TABLE "FeedPost" DROP CONSTRAINT "FeedPost_machineId_fkey";

-- DropForeignKey
ALTER TABLE "FormField" DROP CONSTRAINT "FormField_templateId_fkey";

-- DropForeignKey
ALTER TABLE "FormSubmission" DROP CONSTRAINT "FormSubmission_machineId_fkey";

-- DropForeignKey
ALTER TABLE "FormSubmission" DROP CONSTRAINT "FormSubmission_submittedByUserId_fkey";

-- DropForeignKey
ALTER TABLE "FormSubmission" DROP CONSTRAINT "FormSubmission_templateId_fkey";

-- DropForeignKey
ALTER TABLE "FormSubmissionValue" DROP CONSTRAINT "FormSubmissionValue_fieldId_fkey";

-- DropForeignKey
ALTER TABLE "FormSubmissionValue" DROP CONSTRAINT "FormSubmissionValue_submissionId_fkey";

-- DropForeignKey
ALTER TABLE "FormTemplate" DROP CONSTRAINT "FormTemplate_machineId_fkey";

-- DropForeignKey
ALTER TABLE "HuddleCard" DROP CONSTRAINT "HuddleCard_createdByUserId_fkey";

-- DropForeignKey
ALTER TABLE "HuddleCard" DROP CONSTRAINT "HuddleCard_ownerUserId_fkey";

-- DropForeignKey
ALTER TABLE "Issue" DROP CONSTRAINT "Issue_assignedToUserId_fkey";

-- DropForeignKey
ALTER TABLE "Issue" DROP CONSTRAINT "Issue_machineId_fkey";

-- DropForeignKey
ALTER TABLE "Issue" DROP CONSTRAINT "Issue_reporterUserId_fkey";

-- DropForeignKey
ALTER TABLE "Issue" DROP CONSTRAINT "Issue_resolvedByUserId_fkey";

-- DropForeignKey
ALTER TABLE "IssueAssignment" DROP CONSTRAINT "IssueAssignment_assignedByUserId_fkey";

-- DropForeignKey
ALTER TABLE "IssueAssignment" DROP CONSTRAINT "IssueAssignment_assignedToUserId_fkey";

-- DropForeignKey
ALTER TABLE "IssueAssignment" DROP CONSTRAINT "IssueAssignment_issueId_fkey";

-- DropForeignKey
ALTER TABLE "IssueStatusHistory" DROP CONSTRAINT "IssueStatusHistory_changedByUserId_fkey";

-- DropForeignKey
ALTER TABLE "IssueStatusHistory" DROP CONSTRAINT "IssueStatusHistory_issueId_fkey";

-- DropTable
DROP TABLE "AssetCode";

-- DropTable
DROP TABLE "FeedPost";

-- DropTable
DROP TABLE "FormField";

-- DropTable
DROP TABLE "FormSubmission";

-- DropTable
DROP TABLE "FormSubmissionValue";

-- DropTable
DROP TABLE "FormTemplate";

-- DropTable
DROP TABLE "HuddleCard";

-- DropTable
DROP TABLE "Issue";

-- DropTable
DROP TABLE "IssueAssignment";

-- DropTable
DROP TABLE "IssueStatusHistory";

-- DropEnum
DROP TYPE "AssetType";

-- DropEnum
DROP TYPE "FeedPostType";

-- DropEnum
DROP TYPE "FormFieldType";

-- DropEnum
DROP TYPE "FormTemplateStatus";

-- DropEnum
DROP TYPE "HuddleCardStatus";

-- DropEnum
DROP TYPE "IssuePriority";

-- DropEnum
DROP TYPE "IssueStatus";

