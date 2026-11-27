-- AlterTable
ALTER TABLE "users" ADD COLUMN "birth_date" DATE;

-- CreateEnum
CREATE TYPE "SocialEventRsvpStatus" AS ENUM ('GOING', 'INTERESTED', 'NOT_GOING');

-- CreateTable
CREATE TABLE "social_stories" (
    "id" TEXT NOT NULL,
    "author_id" TEXT NOT NULL,
    "caption" TEXT,
    "background" TEXT,
    "media_id" TEXT,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "social_stories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "social_story_views" (
    "id" TEXT NOT NULL,
    "story_id" TEXT NOT NULL,
    "viewer_id" TEXT NOT NULL,
    "viewed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "social_story_views_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "social_polls" (
    "id" TEXT NOT NULL,
    "post_id" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "allow_multiple" BOOLEAN NOT NULL DEFAULT false,
    "ends_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "social_polls_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "social_poll_options" (
    "id" TEXT NOT NULL,
    "poll_id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "social_poll_options_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "social_poll_votes" (
    "id" TEXT NOT NULL,
    "poll_id" TEXT NOT NULL,
    "option_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "social_poll_votes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "social_events" (
    "id" TEXT NOT NULL,
    "organizer_id" TEXT NOT NULL,
    "department_id" TEXT,
    "group_id" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "location" TEXT,
    "cover_url" TEXT,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "social_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "social_event_rsvps" (
    "id" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "status" "SocialEventRsvpStatus" NOT NULL DEFAULT 'GOING',
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "social_event_rsvps_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "social_stories_expires_at_created_at_idx" ON "social_stories"("expires_at", "created_at");
CREATE INDEX "social_stories_author_id_expires_at_idx" ON "social_stories"("author_id", "expires_at");
CREATE UNIQUE INDEX "social_story_views_story_id_viewer_id_key" ON "social_story_views"("story_id", "viewer_id");
CREATE INDEX "social_story_views_viewer_id_idx" ON "social_story_views"("viewer_id");
CREATE UNIQUE INDEX "social_polls_post_id_key" ON "social_polls"("post_id");
CREATE INDEX "social_poll_options_poll_id_sort_order_idx" ON "social_poll_options"("poll_id", "sort_order");
CREATE UNIQUE INDEX "social_poll_votes_poll_id_option_id_user_id_key" ON "social_poll_votes"("poll_id", "option_id", "user_id");
CREATE INDEX "social_poll_votes_poll_id_user_id_idx" ON "social_poll_votes"("poll_id", "user_id");
CREATE INDEX "social_events_starts_at_idx" ON "social_events"("starts_at");
CREATE INDEX "social_events_organizer_id_idx" ON "social_events"("organizer_id");
CREATE UNIQUE INDEX "social_event_rsvps_event_id_user_id_key" ON "social_event_rsvps"("event_id", "user_id");
CREATE INDEX "social_event_rsvps_user_id_idx" ON "social_event_rsvps"("user_id");

-- AddForeignKey
ALTER TABLE "social_stories" ADD CONSTRAINT "social_stories_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "social_stories" ADD CONSTRAINT "social_stories_media_id_fkey" FOREIGN KEY ("media_id") REFERENCES "social_post_media"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "social_story_views" ADD CONSTRAINT "social_story_views_story_id_fkey" FOREIGN KEY ("story_id") REFERENCES "social_stories"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "social_story_views" ADD CONSTRAINT "social_story_views_viewer_id_fkey" FOREIGN KEY ("viewer_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "social_polls" ADD CONSTRAINT "social_polls_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "social_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "social_poll_options" ADD CONSTRAINT "social_poll_options_poll_id_fkey" FOREIGN KEY ("poll_id") REFERENCES "social_polls"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "social_poll_votes" ADD CONSTRAINT "social_poll_votes_poll_id_fkey" FOREIGN KEY ("poll_id") REFERENCES "social_polls"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "social_poll_votes" ADD CONSTRAINT "social_poll_votes_option_id_fkey" FOREIGN KEY ("option_id") REFERENCES "social_poll_options"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "social_poll_votes" ADD CONSTRAINT "social_poll_votes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "social_events" ADD CONSTRAINT "social_events_organizer_id_fkey" FOREIGN KEY ("organizer_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "social_events" ADD CONSTRAINT "social_events_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "social_events" ADD CONSTRAINT "social_events_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "social_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "social_event_rsvps" ADD CONSTRAINT "social_event_rsvps_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "social_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "social_event_rsvps" ADD CONSTRAINT "social_event_rsvps_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
