-- CreateEnum
CREATE TYPE "SocialGroupPrivacy" AS ENUM ('PUBLIC', 'PRIVATE');
CREATE TYPE "SocialGroupRole" AS ENUM ('ADMIN', 'MEMBER');
CREATE TYPE "SocialGroupMemberStatus" AS ENUM ('ACTIVE', 'PENDING');

-- CreateTable: social_groups
CREATE TABLE "social_groups" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "privacy" "SocialGroupPrivacy" NOT NULL DEFAULT 'PUBLIC',
  "department_id" TEXT,
  "project_id" TEXT,
  "owner_id" TEXT NOT NULL,
  "cover_url" TEXT,
  "deleted_at" TIMESTAMP(3),
  "purge_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "social_groups_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "social_groups_privacy_created_at_idx" ON "social_groups"("privacy", "created_at");
CREATE INDEX "social_groups_owner_id_idx" ON "social_groups"("owner_id");
CREATE INDEX "social_groups_deleted_at_purge_at_idx" ON "social_groups"("deleted_at", "purge_at");

ALTER TABLE "social_groups"
  ADD CONSTRAINT "social_groups_owner_id_fkey"
  FOREIGN KEY ("owner_id") REFERENCES "users"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "social_groups"
  ADD CONSTRAINT "social_groups_department_id_fkey"
  FOREIGN KEY ("department_id") REFERENCES "departments"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "social_groups"
  ADD CONSTRAINT "social_groups_project_id_fkey"
  FOREIGN KEY ("project_id") REFERENCES "projects"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateTable: social_group_members
CREATE TABLE "social_group_members" (
  "id" TEXT NOT NULL,
  "group_id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "role" "SocialGroupRole" NOT NULL DEFAULT 'MEMBER',
  "status" "SocialGroupMemberStatus" NOT NULL DEFAULT 'ACTIVE',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "social_group_members_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "social_group_members_group_id_user_id_key" ON "social_group_members"("group_id", "user_id");
CREATE INDEX "social_group_members_user_id_status_idx" ON "social_group_members"("user_id", "status");
CREATE INDEX "social_group_members_group_id_status_idx" ON "social_group_members"("group_id", "status");

ALTER TABLE "social_group_members"
  ADD CONSTRAINT "social_group_members_group_id_fkey"
  FOREIGN KEY ("group_id") REFERENCES "social_groups"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "social_group_members"
  ADD CONSTRAINT "social_group_members_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable: social_posts (group_id, group_name)
ALTER TABLE "social_posts"
  ADD COLUMN "group_id" TEXT,
  ADD COLUMN "group_name" TEXT;

CREATE INDEX "social_posts_group_id_created_at_idx" ON "social_posts"("group_id", "created_at");

ALTER TABLE "social_posts"
  ADD CONSTRAINT "social_posts_group_id_fkey"
  FOREIGN KEY ("group_id") REFERENCES "social_groups"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
