-- CreateEnum
CREATE TYPE "SocialReactionType" AS ENUM ('LIKE', 'LOVE', 'HAHA', 'WOW', 'SAD', 'ANGRY');

-- AlterTable: social_posts (hashtags, mentions, 30-day trash soft-delete)
ALTER TABLE "social_posts"
  ADD COLUMN "hashtags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "mentioned_user_ids" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "deleted_at" TIMESTAMP(3),
  ADD COLUMN "purge_at" TIMESTAMP(3);

CREATE INDEX "social_posts_deleted_at_purge_at_idx" ON "social_posts"("deleted_at", "purge_at");

-- AlterTable: social_comments (nested parent_id, mentions)
ALTER TABLE "social_comments"
  ADD COLUMN "parent_id" TEXT,
  ADD COLUMN "mentioned_user_ids" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

CREATE INDEX "social_comments_post_id_parent_id_created_at_idx" ON "social_comments"("post_id", "parent_id", "created_at");

ALTER TABLE "social_comments"
  ADD CONSTRAINT "social_comments_parent_id_fkey"
  FOREIGN KEY ("parent_id") REFERENCES "social_comments"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable: social_post_likes (multi-reaction type)
ALTER TABLE "social_post_likes"
  ADD COLUMN "type" "SocialReactionType" NOT NULL DEFAULT 'LIKE';

CREATE INDEX "social_post_likes_post_id_type_idx" ON "social_post_likes"("post_id", "type");
