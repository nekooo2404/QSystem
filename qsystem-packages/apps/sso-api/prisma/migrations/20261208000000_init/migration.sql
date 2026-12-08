-- CreateEnum
CREATE TYPE "SsoUserStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'DISABLED');

-- CreateEnum
CREATE TYPE "SsoRoleType" AS ENUM ('SSO_SUPER_ADMIN', 'SSO_TENANT_ADMIN', 'SSO_AUDITOR', 'SSO_USER');

-- CreateEnum
CREATE TYPE "SsoMfaPolicy" AS ENUM ('NONE', 'OPTIONAL', 'REQUIRED');

-- CreateEnum
CREATE TYPE "SsoInteractionStatus" AS ENUM ('PENDING', 'CONSENT_REQUIRED', 'APPROVED', 'DENIED');

-- CreateEnum
CREATE TYPE "SsoAuditSeverity" AS ENUM ('INFO', 'WARNING', 'HIGH', 'CRITICAL');

-- CreateTable
CREATE TABLE "sso_tenants" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "max_concurrent_sessions" INTEGER NOT NULL DEFAULT 5,
    "session_idle_seconds" INTEGER NOT NULL DEFAULT 1800,
    "session_absolute_seconds" INTEGER NOT NULL DEFAULT 43200,
    "admin_idle_seconds" INTEGER NOT NULL DEFAULT 900,
    "require_mfa_for_admins" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sso_tenants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sso_users" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL DEFAULT 'default',
    "email" TEXT NOT NULL,
    "email_verified" BOOLEAN NOT NULL DEFAULT true,
    "name" TEXT NOT NULL,
    "avatar_url" TEXT,
    "department" TEXT,
    "job_title" TEXT,
    "external_id" TEXT,
    "password_hash" TEXT,
    "groups" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sso_role" "SsoRoleType" NOT NULL DEFAULT 'SSO_USER',
    "is_admin" BOOLEAN NOT NULL DEFAULT false,
    "status" "SsoUserStatus" NOT NULL DEFAULT 'ACTIVE',
    "security_stamp" TEXT NOT NULL DEFAULT '',
    "failed_login_count" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3),
    "disabled_at" TIMESTAMP(3),
    "mfa_enabled" BOOLEAN NOT NULL DEFAULT false,
    "mfa_secret" TEXT,
    "mfa_recovery_code_hashes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "must_change_password" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sso_users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sso_groups" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL DEFAULT 'default',
    "display_name" TEXT NOT NULL,
    "external_id" TEXT,
    "member_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sso_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sso_external_identities" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "provider_sub" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sso_external_identities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sso_clients" (
    "id" TEXT NOT NULL,
    "client_id" TEXT NOT NULL,
    "client_secret_hash" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "owner_email" TEXT,
    "tenant_id" TEXT,
    "allowed_tenants" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "auth_method" TEXT NOT NULL DEFAULT 'client_secret_post',
    "redirect_uris" TEXT[],
    "post_logout_redirect_uris" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "backchannel_logout_uri" TEXT,
    "allowed_grant_types" TEXT[] DEFAULT ARRAY['authorization_code', 'refresh_token']::TEXT[],
    "allowed_scopes" TEXT[] DEFAULT ARRAY['openid', 'profile', 'email', 'groups', 'offline_access']::TEXT[],
    "allowed_audiences" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "access_token_ttl_seconds" INTEGER,
    "id_token_ttl_seconds" INTEGER,
    "refresh_token_ttl_seconds" INTEGER,
    "mfa_policy" "SsoMfaPolicy" NOT NULL DEFAULT 'OPTIONAL',
    "trusted" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sso_clients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sso_sessions" (
    "id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL DEFAULT 'default',
    "security_stamp" TEXT NOT NULL DEFAULT '',
    "ip_address" TEXT,
    "user_agent" TEXT,
    "amr" TEXT[] DEFAULT ARRAY['pwd']::TEXT[],
    "step_up_verified_at" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3) NOT NULL,
    "idle_expires_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sso_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sso_interactions" (
    "id" TEXT NOT NULL,
    "client_id" TEXT NOT NULL,
    "user_id" TEXT,
    "redirect_uri" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "state" TEXT,
    "nonce" TEXT,
    "code_challenge" TEXT NOT NULL,
    "code_challenge_method" TEXT NOT NULL DEFAULT 'S256',
    "prompt" TEXT,
    "status" "SsoInteractionStatus" NOT NULL DEFAULT 'PENDING',
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sso_interactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sso_authorization_codes" (
    "id" TEXT NOT NULL,
    "code_hash" TEXT NOT NULL,
    "client_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "redirect_uri" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "nonce" TEXT,
    "code_challenge" TEXT NOT NULL,
    "code_challenge_method" TEXT NOT NULL DEFAULT 'S256',
    "used_at" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sso_authorization_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sso_refresh_tokens" (
    "id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "family_id" TEXT NOT NULL,
    "client_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "replaced_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sso_refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sso_revoked_tokens" (
    "id" TEXT NOT NULL,
    "jti" TEXT NOT NULL,
    "user_id" TEXT,
    "reason" TEXT,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sso_revoked_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sso_password_reset_tokens" (
    "id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "used_at" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sso_password_reset_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sso_consents" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "client_id" TEXT NOT NULL,
    "scopes" TEXT[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sso_consents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sso_signing_keys" (
    "id" TEXT NOT NULL,
    "kid" TEXT NOT NULL,
    "public_jwk" JSONB NOT NULL,
    "private_key_pem" TEXT NOT NULL,
    "primary" BOOLEAN NOT NULL DEFAULT true,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retired_at" TIMESTAMP(3),

    CONSTRAINT "sso_signing_keys_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sso_audit_logs" (
    "id" TEXT NOT NULL,
    "actor_user_id" TEXT,
    "target_user_id" TEXT,
    "tenant_id" TEXT,
    "client_id" TEXT,
    "action" TEXT NOT NULL,
    "severity" "SsoAuditSeverity" NOT NULL DEFAULT 'INFO',
    "result" TEXT NOT NULL DEFAULT 'SUCCESS',
    "target_type" TEXT,
    "target_id" TEXT,
    "ip_address" TEXT,
    "user_agent" TEXT,
    "correlation_id" TEXT,
    "prev_hash" TEXT,
    "entry_hash" TEXT,
    "metadata" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sso_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sso_passkey_credentials" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "credential_id" TEXT NOT NULL,
    "public_key" TEXT NOT NULL,
    "counter" INTEGER NOT NULL DEFAULT 0,
    "device_name" TEXT NOT NULL DEFAULT 'Passkey',
    "transports" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "last_used_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sso_passkey_credentials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sso_scim_tokens" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL DEFAULT 'default',
    "name" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "prefix" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "last_used_at" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMP(3),

    CONSTRAINT "sso_scim_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sso_email_outbox" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL DEFAULT 'default',
    "to_email" TEXT NOT NULL,
    "template" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT,
    "sent_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sso_email_outbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sso_webhook_endpoints" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL DEFAULT 'default',
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "events" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "secret_enc" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sso_webhook_endpoints_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sso_tenants_slug_key" ON "sso_tenants"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "sso_users_email_key" ON "sso_users"("email");

-- CreateIndex
CREATE INDEX "sso_users_tenant_id_idx" ON "sso_users"("tenant_id");

-- CreateIndex
CREATE INDEX "sso_users_external_id_idx" ON "sso_users"("external_id");

-- CreateIndex
CREATE UNIQUE INDEX "sso_groups_tenant_id_display_name_key" ON "sso_groups"("tenant_id", "display_name");

-- CreateIndex
CREATE INDEX "sso_external_identities_user_id_idx" ON "sso_external_identities"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "sso_external_identities_provider_provider_sub_key" ON "sso_external_identities"("provider", "provider_sub");

-- CreateIndex
CREATE UNIQUE INDEX "sso_clients_client_id_key" ON "sso_clients"("client_id");

-- CreateIndex
CREATE UNIQUE INDEX "sso_sessions_token_hash_key" ON "sso_sessions"("token_hash");

-- CreateIndex
CREATE INDEX "sso_sessions_user_id_revoked_at_idx" ON "sso_sessions"("user_id", "revoked_at");

-- CreateIndex
CREATE INDEX "sso_sessions_tenant_id_idx" ON "sso_sessions"("tenant_id");

-- CreateIndex
CREATE INDEX "sso_interactions_expires_at_idx" ON "sso_interactions"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "sso_authorization_codes_code_hash_key" ON "sso_authorization_codes"("code_hash");

-- CreateIndex
CREATE INDEX "sso_authorization_codes_expires_at_idx" ON "sso_authorization_codes"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "sso_refresh_tokens_token_hash_key" ON "sso_refresh_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "sso_refresh_tokens_family_id_idx" ON "sso_refresh_tokens"("family_id");

-- CreateIndex
CREATE INDEX "sso_refresh_tokens_session_id_idx" ON "sso_refresh_tokens"("session_id");

-- CreateIndex
CREATE INDEX "sso_refresh_tokens_user_id_client_id_idx" ON "sso_refresh_tokens"("user_id", "client_id");

-- CreateIndex
CREATE UNIQUE INDEX "sso_revoked_tokens_jti_key" ON "sso_revoked_tokens"("jti");

-- CreateIndex
CREATE INDEX "sso_revoked_tokens_expires_at_idx" ON "sso_revoked_tokens"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "sso_password_reset_tokens_token_hash_key" ON "sso_password_reset_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "sso_password_reset_tokens_expires_at_idx" ON "sso_password_reset_tokens"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "sso_consents_user_id_client_id_key" ON "sso_consents"("user_id", "client_id");

-- CreateIndex
CREATE UNIQUE INDEX "sso_signing_keys_kid_key" ON "sso_signing_keys"("kid");

-- CreateIndex
CREATE INDEX "sso_audit_logs_created_at_idx" ON "sso_audit_logs"("created_at");

-- CreateIndex
CREATE INDEX "sso_audit_logs_actor_user_id_idx" ON "sso_audit_logs"("actor_user_id");

-- CreateIndex
CREATE INDEX "sso_audit_logs_tenant_id_created_at_idx" ON "sso_audit_logs"("tenant_id", "created_at");

-- CreateIndex
CREATE INDEX "sso_audit_logs_severity_idx" ON "sso_audit_logs"("severity");

-- CreateIndex
CREATE UNIQUE INDEX "sso_passkey_credentials_credential_id_key" ON "sso_passkey_credentials"("credential_id");

-- CreateIndex
CREATE INDEX "sso_passkey_credentials_user_id_idx" ON "sso_passkey_credentials"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "sso_scim_tokens_token_hash_key" ON "sso_scim_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "sso_scim_tokens_tenant_id_active_idx" ON "sso_scim_tokens"("tenant_id", "active");

-- CreateIndex
CREATE INDEX "sso_email_outbox_status_created_at_idx" ON "sso_email_outbox"("status", "created_at");

-- CreateIndex
CREATE INDEX "sso_webhook_endpoints_tenant_id_active_idx" ON "sso_webhook_endpoints"("tenant_id", "active");

-- AddForeignKey
ALTER TABLE "sso_external_identities" ADD CONSTRAINT "sso_external_identities_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "sso_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sso_sessions" ADD CONSTRAINT "sso_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "sso_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sso_authorization_codes" ADD CONSTRAINT "sso_authorization_codes_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "sso_clients"("client_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sso_authorization_codes" ADD CONSTRAINT "sso_authorization_codes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "sso_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sso_authorization_codes" ADD CONSTRAINT "sso_authorization_codes_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "sso_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sso_refresh_tokens" ADD CONSTRAINT "sso_refresh_tokens_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "sso_clients"("client_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sso_refresh_tokens" ADD CONSTRAINT "sso_refresh_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "sso_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sso_refresh_tokens" ADD CONSTRAINT "sso_refresh_tokens_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "sso_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sso_password_reset_tokens" ADD CONSTRAINT "sso_password_reset_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "sso_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sso_consents" ADD CONSTRAINT "sso_consents_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "sso_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sso_consents" ADD CONSTRAINT "sso_consents_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "sso_clients"("client_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sso_audit_logs" ADD CONSTRAINT "sso_audit_logs_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "sso_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sso_passkey_credentials" ADD CONSTRAINT "sso_passkey_credentials_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "sso_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

