-- P1 Security (Section 5.2): Least-privilege database role separation & append-only audit logs.
-- Separates `qsystem_worker` (background workers) from `qsystem_app` (API runtime)
-- and makes `audit_logs` strictly append-only (no UPDATE / DELETE) for application roles.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'qsystem_worker') THEN
    CREATE ROLE qsystem_worker NOLOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO qsystem_worker;
GRANT SELECT, INSERT, UPDATE ON TABLE
  domain_events,
  domain_event_deliveries,
  background_jobs,
  notifications
TO qsystem_worker;
GRANT SELECT, INSERT ON TABLE audit_logs TO qsystem_worker;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO qsystem_worker;

-- Enforce append-only audit_logs for qsystem_app (OWASP ASVS V7 / tamper resistance)
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE audit_logs FROM qsystem_app;
GRANT SELECT, INSERT ON TABLE audit_logs TO qsystem_app;
