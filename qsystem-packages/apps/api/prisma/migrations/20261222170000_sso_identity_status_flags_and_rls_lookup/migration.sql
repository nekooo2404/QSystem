-- Enterprise SSO Final Fix Wave:
-- 1. Separate tenant_disabled and app_detached flags on sso_identity_links so
--    USER_ENABLED can never reverse TENANT_DISABLED or APP_DETACHED.
-- 2. SECURITY DEFINER auth_user_tenant_lookup(p_user_id) so PrismaService.withIdentity
--    and IamService.setTxUserContext resolve non-default tenant_id BEFORE setting
--    app.current_tenant_id under AS RESTRICTIVE RLS.

ALTER TABLE "sso_identity_links"
    ADD COLUMN IF NOT EXISTS "tenant_disabled" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS "app_detached" BOOLEAN NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION auth_user_tenant_lookup(p_user_id TEXT)
RETURNS TABLE (
    id TEXT,
    tenant_id TEXT,
    role "Role",
    department_id TEXT,
    status TEXT
) AS $$
    SELECT u.id, u.tenant_id, u.role, u.department_id, u.status
    FROM users u
    WHERE u.id = p_user_id;
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'qsystem_app') THEN
        GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "sso_identity_links" TO qsystem_app;
        GRANT EXECUTE ON FUNCTION auth_user_tenant_lookup(TEXT) TO qsystem_app;
    END IF;
END $$;
