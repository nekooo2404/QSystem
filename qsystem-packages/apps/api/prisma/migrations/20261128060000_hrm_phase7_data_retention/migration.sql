-- AlterTable
ALTER TABLE "users"
ADD COLUMN "deletion_requested_at" TIMESTAMP(3),
ADD COLUMN "deletion_scheduled_for" TIMESTAMP(3),
ADD COLUMN "deletion_reason" TEXT,
ADD COLUMN "legal_hold" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "legal_hold_reason" TEXT;

-- CreateIndex
CREATE INDEX "users_deletion_scheduled_for_idx" ON "users"("deletion_scheduled_for");
