-- AlterTable
ALTER TABLE "User" ADD COLUMN     "loginFailedAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "loginLockedUntil" TIMESTAMP(3),
ADD COLUMN     "signatureFailedAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "signatureLockedUntil" TIMESTAMP(3);
