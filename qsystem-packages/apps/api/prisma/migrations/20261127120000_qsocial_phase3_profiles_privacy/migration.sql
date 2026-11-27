-- CreateEnum
CREATE TYPE "SocialPostVisibility" AS ENUM ('COMPANY', 'DEPARTMENT', 'FRIENDS', 'PRIVATE');
CREATE TYPE "SocialFriendshipStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED');

-- AlterTable: users (bio & cover_url for QSocial profile)
ALTER TABLE "users"
  ADD COLUMN "bio" TEXT,
  ADD COLUMN "cover_url" TEXT;

-- AlterTable: social_posts (visibility)
ALTER TABLE "social_posts"
  ADD COLUMN "visibility" "SocialPostVisibility" NOT NULL DEFAULT 'COMPANY';

CREATE INDEX "social_posts_visibility_created_at_idx" ON "social_posts"("visibility", "created_at");

-- CreateTable: social_follows
CREATE TABLE "social_follows" (
  "id" TEXT NOT NULL,
  "follower_id" TEXT NOT NULL,
  "following_id" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "social_follows_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "social_follows_follower_id_following_id_key" ON "social_follows"("follower_id", "following_id");
CREATE INDEX "social_follows_follower_id_idx" ON "social_follows"("follower_id");
CREATE INDEX "social_follows_following_id_idx" ON "social_follows"("following_id");

ALTER TABLE "social_follows"
  ADD CONSTRAINT "social_follows_follower_id_fkey"
  FOREIGN KEY ("follower_id") REFERENCES "users"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "social_follows"
  ADD CONSTRAINT "social_follows_following_id_fkey"
  FOREIGN KEY ("following_id") REFERENCES "users"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable: social_friendships
CREATE TABLE "social_friendships" (
  "id" TEXT NOT NULL,
  "requester_id" TEXT NOT NULL,
  "addressee_id" TEXT NOT NULL,
  "status" "SocialFriendshipStatus" NOT NULL DEFAULT 'PENDING',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "social_friendships_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "social_friendships_requester_id_addressee_id_key" ON "social_friendships"("requester_id", "addressee_id");
CREATE INDEX "social_friendships_addressee_id_status_idx" ON "social_friendships"("addressee_id", "status");
CREATE INDEX "social_friendships_requester_id_status_idx" ON "social_friendships"("requester_id", "status");

ALTER TABLE "social_friendships"
  ADD CONSTRAINT "social_friendships_requester_id_fkey"
  FOREIGN KEY ("requester_id") REFERENCES "users"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "social_friendships"
  ADD CONSTRAINT "social_friendships_addressee_id_fkey"
  FOREIGN KEY ("addressee_id") REFERENCES "users"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
