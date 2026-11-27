-- CreateEnum
CREATE TYPE "SocialMediaKind" AS ENUM ('IMAGE', 'VIDEO', 'FILE');
CREATE TYPE "SocialMediaProvider" AS ENUM ('LOCAL', 'R2', 'CLOUDFLARE_STREAM');

-- CreateTable: social_albums
CREATE TABLE "social_albums" (
  "id" TEXT NOT NULL,
  "owner_id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT,
  "cover_url" TEXT,
  "deleted_at" TIMESTAMP(3),
  "purge_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "social_albums_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "social_albums_owner_id_created_at_idx" ON "social_albums"("owner_id", "created_at");
CREATE INDEX "social_albums_deleted_at_purge_at_idx" ON "social_albums"("deleted_at", "purge_at");

ALTER TABLE "social_albums"
  ADD CONSTRAINT "social_albums_owner_id_fkey"
  FOREIGN KEY ("owner_id") REFERENCES "users"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable: social_post_media
CREATE TABLE "social_post_media" (
  "id" TEXT NOT NULL,
  "post_id" TEXT,
  "album_id" TEXT,
  "uploader_id" TEXT NOT NULL,
  "kind" "SocialMediaKind" NOT NULL DEFAULT 'IMAGE',
  "provider" "SocialMediaProvider" NOT NULL DEFAULT 'LOCAL',
  "object_key" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "thumbnail_url" TEXT,
  "stream_uid" TEXT,
  "file_name" TEXT NOT NULL,
  "mime_type" TEXT NOT NULL,
  "size_bytes" INTEGER NOT NULL,
  "width" INTEGER,
  "height" INTEGER,
  "duration_sec" INTEGER,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "social_post_media_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "social_post_media_post_id_sort_order_idx" ON "social_post_media"("post_id", "sort_order");
CREATE INDEX "social_post_media_album_id_created_at_idx" ON "social_post_media"("album_id", "created_at");
CREATE INDEX "social_post_media_uploader_id_idx" ON "social_post_media"("uploader_id");

ALTER TABLE "social_post_media"
  ADD CONSTRAINT "social_post_media_post_id_fkey"
  FOREIGN KEY ("post_id") REFERENCES "social_posts"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "social_post_media"
  ADD CONSTRAINT "social_post_media_album_id_fkey"
  FOREIGN KEY ("album_id") REFERENCES "social_albums"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "social_post_media"
  ADD CONSTRAINT "social_post_media_uploader_id_fkey"
  FOREIGN KEY ("uploader_id") REFERENCES "users"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
