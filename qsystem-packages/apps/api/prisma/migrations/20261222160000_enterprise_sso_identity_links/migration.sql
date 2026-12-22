-- Enterprise SSO Proposal v2.3: Immutable (issuer, subject) identity links
-- and idempotent lifecycle event deduplication ledger.

CREATE TABLE IF NOT EXISTS "sso_identity_links" (
    "id" TEXT NOT NULL,
    "issuer" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "tenant_slug" TEXT NOT NULL,
    "last_event_version" BIGINT NOT NULL DEFAULT 0,
    "sso_disabled" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sso_identity_links_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "sso_identity_links_issuer_subject_key"
    ON "sso_identity_links"("issuer", "subject");

CREATE INDEX IF NOT EXISTS "sso_identity_links_user_id_idx"
    ON "sso_identity_links"("user_id");

CREATE INDEX IF NOT EXISTS "sso_identity_links_tenant_slug_idx"
    ON "sso_identity_links"("tenant_slug");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'sso_identity_links_user_id_fkey'
    ) THEN
        ALTER TABLE "sso_identity_links"
            ADD CONSTRAINT "sso_identity_links_user_id_fkey"
            FOREIGN KEY ("user_id") REFERENCES "users"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS "sso_processed_events" (
    "event_id" TEXT NOT NULL,
    "issuer" TEXT,
    "subject" TEXT,
    "event_version" BIGINT NOT NULL DEFAULT 0,
    "processed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sso_processed_events_pkey" PRIMARY KEY ("event_id")
);

-- Least-privilege runtime role grants
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'qsystem_app') THEN
        GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "sso_identity_links", "sso_processed_events" TO qsystem_app;
    END IF;
END $$;
