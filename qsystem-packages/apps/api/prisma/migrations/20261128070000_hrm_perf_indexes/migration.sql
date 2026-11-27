-- Performance indexes for 500-CCU workload: RBAC viewer resolution, HRM analytics, leave & contract lookups.
CREATE INDEX IF NOT EXISTS "departments_manager_id_idx" ON "departments"("manager_id");
CREATE INDEX IF NOT EXISTS "users_status_idx" ON "users"("status");
CREATE INDEX IF NOT EXISTS "users_department_id_idx" ON "users"("department_id");
CREATE INDEX IF NOT EXISTS "users_reports_to_id_idx" ON "users"("reports_to_id");
CREATE INDEX IF NOT EXISTS "audit_logs_action_created_at_idx" ON "audit_logs"("action", "created_at");
CREATE INDEX IF NOT EXISTS "audit_logs_actor_id_created_at_idx" ON "audit_logs"("actor_id", "created_at");
CREATE INDEX IF NOT EXISTS "leave_requests_from_date_status_idx" ON "leave_requests"("from_date", "status");
CREATE INDEX IF NOT EXISTS "hrm_contracts_status_end_date_idx" ON "hrm_contracts"("status", "end_date");
