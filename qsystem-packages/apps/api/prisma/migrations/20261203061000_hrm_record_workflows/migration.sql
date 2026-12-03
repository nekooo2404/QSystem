-- Existing active contracts remain active. New contracts start as drafts.
ALTER TYPE "HrmContractStatus" ADD VALUE IF NOT EXISTS 'DRAFT';
ALTER TYPE "HrmContractStatus" ADD VALUE IF NOT EXISTS 'SUBMITTED';
ALTER TYPE "HrmContractStatus" ADD VALUE IF NOT EXISTS 'APPROVED';
ALTER TYPE "HrmContractStatus" ADD VALUE IF NOT EXISTS 'REJECTED';
ALTER TABLE hrm_contracts ADD COLUMN approved_by_id TEXT,
  ADD COLUMN signed_document_id TEXT, ADD COLUMN signed_at TIMESTAMP(3);
CREATE TABLE hrm_decisions (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  code TEXT NOT NULL, type TEXT NOT NULL, title TEXT NOT NULL, effective_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'DRAFT', notes TEXT, job_title TEXT, department_id TEXT,
  created_by_id TEXT NOT NULL, approved_by_id TEXT, applied_at TIMESTAMP(3),
  version INTEGER NOT NULL DEFAULT 1, created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP(3) NOT NULL
);
CREATE INDEX hrm_decisions_user_id_status_idx ON hrm_decisions(user_id,status);
ALTER TABLE hrm_decisions ENABLE ROW LEVEL SECURITY;
CREATE POLICY hrm_decisions_tenant ON hrm_decisions AS RESTRICTIVE FOR ALL USING (
  EXISTS (SELECT 1 FROM users u WHERE u.id=hrm_decisions.user_id AND COALESCE(u.tenant_id,'qsystem-default')=COALESCE(NULLIF(current_setting('app.current_tenant_id',true),''),'qsystem-default'))
) WITH CHECK (
  EXISTS (SELECT 1 FROM users u WHERE u.id=hrm_decisions.user_id AND COALESCE(u.tenant_id,'qsystem-default')=COALESCE(NULLIF(current_setting('app.current_tenant_id',true),''),'qsystem-default'))
);
CREATE POLICY users_hr_directory_read ON users FOR SELECT USING (
  app_current_role() = 'HR' AND COALESCE(tenant_id,'qsystem-default') = COALESCE(NULLIF(current_setting('app.current_tenant_id',true),''),'qsystem-default')
);
CREATE POLICY departments_hr_directory_read ON departments FOR SELECT USING (
  app_current_role() = 'HR' AND COALESCE(tenant_id,'qsystem-default') = COALESCE(NULLIF(current_setting('app.current_tenant_id',true),''),'qsystem-default')
);
CREATE POLICY hrm_decisions_read ON hrm_decisions FOR SELECT USING (
  app_current_role() IN ('DIRECTOR','HR') OR app_can_manage_user(user_id)
);
CREATE POLICY hrm_decisions_write ON hrm_decisions FOR INSERT WITH CHECK (
  app_current_role() IN ('DIRECTOR','HR') AND created_by_id = current_setting('app.current_user_id',true)
);
CREATE POLICY hrm_decisions_update ON hrm_decisions FOR UPDATE USING (
  app_current_role() IN ('DIRECTOR','HR')
) WITH CHECK (app_current_role() IN ('DIRECTOR','HR'));
DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='qsystem_app') THEN
GRANT SELECT, INSERT, UPDATE ON hrm_decisions TO qsystem_app;
END IF; END $$;
