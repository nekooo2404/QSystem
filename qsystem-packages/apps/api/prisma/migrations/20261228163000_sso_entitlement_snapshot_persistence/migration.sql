-- Durable Enterprise SSO Entitlement Snapshot cache per Silo.
-- Eliminates cold-start fail-open if QSystem API restarts while SSO is unreachable.

CREATE TABLE IF NOT EXISTS "sso_entitlement_snapshots" (
    "tenant_slug" TEXT NOT NULL,
    "product_code" TEXT NOT NULL,
    "snapshot_json" JSONB NOT NULL,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY ("tenant_slug", "product_code")
);

CREATE OR REPLACE FUNCTION sso_entitlement_save_snapshot(
    p_tenant_slug TEXT,
    p_product_code TEXT,
    p_snapshot_json JSONB
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    INSERT INTO "sso_entitlement_snapshots" ("tenant_slug", "product_code", "snapshot_json", "updated_at")
    VALUES (LOWER(BTRIM(p_tenant_slug)), LOWER(BTRIM(p_product_code)), p_snapshot_json, NOW())
    ON CONFLICT ("tenant_slug", "product_code")
    DO UPDATE SET
        "snapshot_json" = EXCLUDED."snapshot_json",
        "updated_at" = NOW();
END;
$$;

CREATE OR REPLACE FUNCTION sso_entitlement_load_snapshot(
    p_tenant_slug TEXT,
    p_product_code TEXT
)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT "snapshot_json"
    FROM "sso_entitlement_snapshots"
    WHERE "tenant_slug" = LOWER(BTRIM(p_tenant_slug))
      AND "product_code" = LOWER(BTRIM(p_product_code))
    LIMIT 1;
$$;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'qsystem_app') THEN
        GRANT EXECUTE ON FUNCTION sso_entitlement_save_snapshot(TEXT, TEXT, JSONB) TO qsystem_app;
        GRANT EXECUTE ON FUNCTION sso_entitlement_load_snapshot(TEXT, TEXT) TO qsystem_app;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'qsystem_worker') THEN
        GRANT EXECUTE ON FUNCTION sso_entitlement_load_snapshot(TEXT, TEXT) TO qsystem_worker;
    END IF;
END $$;
