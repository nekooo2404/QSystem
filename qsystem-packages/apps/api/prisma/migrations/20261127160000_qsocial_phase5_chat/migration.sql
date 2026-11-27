-- CreateEnum
CREATE TYPE "SocialConversationType" AS ENUM ('DIRECT', 'GROUP');

-- CreateTable
CREATE TABLE "social_conversations" (
    "id" TEXT NOT NULL,
    "type" "SocialConversationType" NOT NULL DEFAULT 'DIRECT',
    "title" TEXT,
    "direct_key" TEXT,
    "created_by_id" TEXT NOT NULL,
    "last_message_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "social_conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "social_conversation_members" (
    "id" TEXT NOT NULL,
    "conversation_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "role" "SocialGroupRole" NOT NULL DEFAULT 'MEMBER',
    "archived_at" TIMESTAMP(3),
    "cleared_before_at" TIMESTAMP(3),
    "last_read_at" TIMESTAMP(3),
    "joined_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "social_conversation_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "social_messages" (
    "id" TEXT NOT NULL,
    "conversation_id" TEXT NOT NULL,
    "sender_id" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "media_id" TEXT,
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "social_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "social_message_hiddens" (
    "id" TEXT NOT NULL,
    "message_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "social_message_hiddens_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "social_conversations_direct_key_key" ON "social_conversations"("direct_key");

-- CreateIndex
CREATE INDEX "social_conversations_last_message_at_idx" ON "social_conversations"("last_message_at");

-- CreateIndex
CREATE INDEX "social_conversations_created_by_id_idx" ON "social_conversations"("created_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "social_conversation_members_conversation_id_user_id_key" ON "social_conversation_members"("conversation_id", "user_id");

-- CreateIndex
CREATE INDEX "social_conversation_members_user_id_archived_at_idx" ON "social_conversation_members"("user_id", "archived_at");

-- CreateIndex
CREATE INDEX "social_conversation_members_conversation_id_idx" ON "social_conversation_members"("conversation_id");

-- CreateIndex
CREATE INDEX "social_messages_conversation_id_created_at_idx" ON "social_messages"("conversation_id", "created_at");

-- CreateIndex
CREATE INDEX "social_messages_sender_id_idx" ON "social_messages"("sender_id");

-- CreateIndex
CREATE UNIQUE INDEX "social_message_hiddens_message_id_user_id_key" ON "social_message_hiddens"("message_id", "user_id");

-- CreateIndex
CREATE INDEX "social_message_hiddens_user_id_idx" ON "social_message_hiddens"("user_id");

-- AddForeignKey
ALTER TABLE "social_conversations" ADD CONSTRAINT "social_conversations_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "social_conversation_members" ADD CONSTRAINT "social_conversation_members_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "social_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "social_conversation_members" ADD CONSTRAINT "social_conversation_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "social_messages" ADD CONSTRAINT "social_messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "social_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "social_messages" ADD CONSTRAINT "social_messages_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "social_messages" ADD CONSTRAINT "social_messages_media_id_fkey" FOREIGN KEY ("media_id") REFERENCES "social_post_media"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "social_message_hiddens" ADD CONSTRAINT "social_message_hiddens_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "social_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "social_message_hiddens" ADD CONSTRAINT "social_message_hiddens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
