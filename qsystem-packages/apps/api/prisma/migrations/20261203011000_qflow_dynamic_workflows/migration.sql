-- Phase 1B: QFlow dynamic workflows & generic approval requests + RLS + specialist HR/ACCOUNTANT RLS policies.

CREATE TYPE "FlowCategory" AS ENUM (
  'EXPENSE_CLAIM',
  'ADVANCE_PAYMENT',
  'BUSINESS_TRIP',
  'PROCUREMENT_REQUEST',
  'ASSET_REQUEST',
  'LEAVE_REQUEST',
  'CONTRACT_APPROVAL',
  'GENERAL_ADMIN'
);

CREATE TYPE "FlowRequestStatus" AS ENUM (
  'DRAFT',
  'PENDING',
  'IN_PROGRESS',
  'APPROVED',
  'REJECTED',
  'CANCELLED'
);

CREATE TYPE "FlowStepStatus" AS ENUM (
  'PENDING',
  'APPROVED',
  'REJECTED',
  'SKIPPED'
);

CREATE TABLE "workflow_definitions" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL DEFAULT 'qsystem-default',
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "category" "FlowCategory" NOT NULL DEFAULT 'GENERAL_ADMIN',
  "description" TEXT,
  "allow_self_approval" BOOLEAN NOT NULL DEFAULT false,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_by_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "workflow_definitions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "workflow_definition_steps" (
  "id" TEXT NOT NULL,
  "definition_id" TEXT NOT NULL,
  "step_index" INTEGER NOT NULL,
  "name" TEXT NOT NULL,
  "required_role" "Role" NOT NULL,
  "min_amount_vnd" BIGINT,
  "allow_delegation" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "workflow_definition_steps_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "flow_requests" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL DEFAULT 'qsystem-default',
  "code" TEXT NOT NULL,
  "definition_id" TEXT NOT NULL,
  "category" "FlowCategory" NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT,
  "amount_vnd" BIGINT,
  "due_date" TIMESTAMPTZ(6),
  "metadata" JSONB,
  "requester_id" TEXT NOT NULL,
  "department_id" TEXT,
  "status" "FlowRequestStatus" NOT NULL DEFAULT 'PENDING',
  "current_step_index" INTEGER NOT NULL DEFAULT 0,
  "decided_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "flow_requests_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "flow_approval_steps" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL DEFAULT 'qsystem-default',
  "request_id" TEXT NOT NULL,
  "step_index" INTEGER NOT NULL,
  "name" TEXT NOT NULL,
  "required_role" "Role" NOT NULL,
  "allow_delegation" BOOLEAN NOT NULL DEFAULT true,
  "status" "FlowStepStatus" NOT NULL DEFAULT 'PENDING',
  "actor_id" TEXT,
  "acting_for_user_id" TEXT,
  "comment" TEXT,
  "decided_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "flow_approval_steps_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "workflow_definitions_tenant_id_code_key" ON "workflow_definitions"("tenant_id", "code");
CREATE INDEX "workflow_definitions_tenant_id_is_active_category_idx" ON "workflow_definitions"("tenant_id", "is_active", "category");

CREATE UNIQUE INDEX "workflow_definition_steps_definition_id_step_index_key" ON "workflow_definition_steps"("definition_id", "step_index");

CREATE UNIQUE INDEX "flow_requests_tenant_id_code_key" ON "flow_requests"("tenant_id", "code");
CREATE INDEX "flow_requests_tenant_id_requester_id_status_idx" ON "flow_requests"("tenant_id", "requester_id", "status");
CREATE INDEX "flow_requests_tenant_id_status_created_at_idx" ON "flow_requests"("tenant_id", "status", "created_at");

CREATE UNIQUE INDEX "flow_approval_steps_request_id_step_index_key" ON "flow_approval_steps"("request_id", "step_index");
CREATE INDEX "flow_approval_steps_tenant_id_required_role_status_idx" ON "flow_approval_steps"("tenant_id", "required_role", "status");

ALTER TABLE "workflow_definition_steps"
  ADD CONSTRAINT "workflow_definition_steps_definition_id_fkey"
  FOREIGN KEY ("definition_id") REFERENCES "workflow_definitions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "flow_requests"
  ADD CONSTRAINT "flow_requests_definition_id_fkey"
  FOREIGN KEY ("definition_id") REFERENCES "workflow_definitions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "flow_requests"
  ADD CONSTRAINT "flow_requests_requester_id_fkey"
  FOREIGN KEY ("requester_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "flow_requests"
  ADD CONSTRAINT "flow_requests_department_id_fkey"
  FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "flow_approval_steps"
  ADD CONSTRAINT "flow_approval_steps_request_id_fkey"
  FOREIGN KEY ("request_id") REFERENCES "flow_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "flow_approval_steps"
  ADD CONSTRAINT "flow_approval_steps_actor_id_fkey"
  FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ---- Row-Level Security for QFlow tables ----

ALTER TABLE "workflow_definitions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "workflow_definition_steps" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "flow_requests" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "flow_approval_steps" ENABLE ROW LEVEL SECURITY;

-- Restrictive tenant boundary policies
CREATE POLICY tenant_boundary_workflow_definitions ON "workflow_definitions"
  AS RESTRICTIVE FOR ALL
  USING (tenant_id = COALESCE(NULLIF(current_setting('app.current_tenant_id', true), ''), 'qsystem-default'))
  WITH CHECK (tenant_id = COALESCE(NULLIF(current_setting('app.current_tenant_id', true), ''), 'qsystem-default'));

CREATE POLICY tenant_boundary_flow_requests ON "flow_requests"
  AS RESTRICTIVE FOR ALL
  USING (tenant_id = COALESCE(NULLIF(current_setting('app.current_tenant_id', true), ''), 'qsystem-default'))
  WITH CHECK (tenant_id = COALESCE(NULLIF(current_setting('app.current_tenant_id', true), ''), 'qsystem-default'));

CREATE POLICY tenant_boundary_flow_approval_steps ON "flow_approval_steps"
  AS RESTRICTIVE FOR ALL
  USING (tenant_id = COALESCE(NULLIF(current_setting('app.current_tenant_id', true), ''), 'qsystem-default'))
  WITH CHECK (tenant_id = COALESCE(NULLIF(current_setting('app.current_tenant_id', true), ''), 'qsystem-default'));

-- Permissive policies for workflow_definitions & steps
CREATE POLICY workflow_definitions_select ON "workflow_definitions"
  FOR SELECT USING (true);

CREATE POLICY workflow_definitions_write ON "workflow_definitions"
  FOR ALL
  USING ((SELECT public.app_current_role()) = 'DIRECTOR')
  WITH CHECK ((SELECT public.app_current_role()) = 'DIRECTOR');

CREATE POLICY workflow_definition_steps_select ON "workflow_definition_steps"
  FOR SELECT USING (true);

CREATE POLICY workflow_definition_steps_write ON "workflow_definition_steps"
  FOR ALL
  USING ((SELECT public.app_current_role()) = 'DIRECTOR')
  WITH CHECK ((SELECT public.app_current_role()) = 'DIRECTOR');

-- Permissive policies for flow_requests (requester, department manager, assigned step role, active delegate, or DIRECTOR)
CREATE POLICY flow_requests_select ON "flow_requests"
  FOR SELECT
  USING (
    (SELECT public.app_current_role()) = 'DIRECTOR'
    OR requester_id = (SELECT current_setting('app.current_user_id', true))
    OR (department_id IS NOT NULL AND department_id IN (SELECT public.app_managed_departments()))
    OR EXISTS (
      SELECT 1 FROM "flow_approval_steps" s
      WHERE s.request_id = "flow_requests".id
        AND s.required_role = (SELECT public.app_current_role())
    )
    OR EXISTS (
      SELECT 1 FROM "approval_delegations" d
      WHERE d.to_user_id = (SELECT current_setting('app.current_user_id', true))
        AND d.starts_at <= CURRENT_TIMESTAMP
        AND d.ends_at >= CURRENT_TIMESTAMP
    )
  );

CREATE POLICY flow_requests_insert ON "flow_requests"
  FOR INSERT
  WITH CHECK (
    (SELECT public.app_current_role()) = 'DIRECTOR'
    OR requester_id = (SELECT current_setting('app.current_user_id', true))
  );

CREATE POLICY flow_requests_update ON "flow_requests"
  FOR UPDATE
  USING (
    (SELECT public.app_current_role()) = 'DIRECTOR'
    OR requester_id = (SELECT current_setting('app.current_user_id', true))
    OR (department_id IS NOT NULL AND department_id IN (SELECT public.app_managed_departments()))
    OR EXISTS (
      SELECT 1 FROM "flow_approval_steps" s
      WHERE s.request_id = "flow_requests".id
        AND s.required_role = (SELECT public.app_current_role())
    )
    OR EXISTS (
      SELECT 1 FROM "approval_delegations" d
      WHERE d.to_user_id = (SELECT current_setting('app.current_user_id', true))
        AND d.starts_at <= CURRENT_TIMESTAMP
        AND d.ends_at >= CURRENT_TIMESTAMP
    )
  )
  WITH CHECK (true);

CREATE POLICY flow_requests_delete ON "flow_requests"
  FOR DELETE
  USING (
    (SELECT public.app_current_role()) = 'DIRECTOR'
    OR (
      requester_id = (SELECT current_setting('app.current_user_id', true))
      AND status IN ('DRAFT', 'CANCELLED')
    )
  );

-- Permissive policies for flow_approval_steps
CREATE POLICY flow_approval_steps_access ON "flow_approval_steps"
  FOR ALL
  USING (
    (SELECT public.app_current_role()) = 'DIRECTOR'
    OR required_role = (SELECT public.app_current_role())
    OR EXISTS (
      SELECT 1 FROM "flow_requests" r
      WHERE r.id = "flow_approval_steps".request_id
        AND (
          r.requester_id = (SELECT current_setting('app.current_user_id', true))
          OR (r.department_id IS NOT NULL AND r.department_id IN (SELECT public.app_managed_departments()))
        )
    )
    OR EXISTS (
      SELECT 1 FROM "approval_delegations" d
      WHERE d.to_user_id = (SELECT current_setting('app.current_user_id', true))
        AND d.starts_at <= CURRENT_TIMESTAMP
        AND d.ends_at >= CURRENT_TIMESTAMP
    )
  )
  WITH CHECK (true);

-- ---- Specialist Role RLS additions (non-breaking permissive policies) ----

-- HR role: company-wide HR management on profiles, contracts, documents, leave, overtime, attendance, onboarding
CREATE POLICY hrm_profiles_hr_specialist ON "hrm_employee_profiles"
  FOR ALL
  USING ((SELECT public.app_current_role()) = 'HR')
  WITH CHECK ((SELECT public.app_current_role()) = 'HR');

CREATE POLICY hrm_contracts_hr_specialist ON "hrm_contracts"
  FOR ALL
  USING ((SELECT public.app_current_role()) = 'HR')
  WITH CHECK ((SELECT public.app_current_role()) = 'HR');

CREATE POLICY hrm_documents_hr_specialist ON "hrm_documents"
  FOR ALL
  USING ((SELECT public.app_current_role()) = 'HR')
  WITH CHECK ((SELECT public.app_current_role()) = 'HR');

CREATE POLICY hrm_overtime_hr_specialist ON "hrm_overtime_requests"
  FOR ALL
  USING ((SELECT public.app_current_role()) = 'HR')
  WITH CHECK ((SELECT public.app_current_role()) = 'HR');

CREATE POLICY hrm_leave_balances_hr_specialist ON "hrm_annual_leave_balances"
  FOR ALL
  USING ((SELECT public.app_current_role()) = 'HR')
  WITH CHECK ((SELECT public.app_current_role()) = 'HR');

CREATE POLICY hrm_onboarding_plans_hr_specialist ON "hrm_onboarding_plans"
  FOR ALL
  USING ((SELECT public.app_current_role()) = 'HR')
  WITH CHECK ((SELECT public.app_current_role()) = 'HR');

CREATE POLICY hrm_onboarding_tasks_hr_specialist ON "hrm_onboarding_tasks"
  FOR ALL
  USING ((SELECT public.app_current_role()) = 'HR')
  WITH CHECK ((SELECT public.app_current_role()) = 'HR');

CREATE POLICY leave_requests_hr_specialist ON "leave_requests"
  FOR ALL
  USING ((SELECT public.app_current_role()) = 'HR')
  WITH CHECK ((SELECT public.app_current_role()) = 'HR');

CREATE POLICY attendance_records_hr_specialist ON "attendance_records"
  FOR ALL
  USING ((SELECT public.app_current_role()) = 'HR')
  WITH CHECK ((SELECT public.app_current_role()) = 'HR');

-- ACCOUNTANT role: read-only access to payroll periods, payslips & payroll audits
CREATE POLICY hrm_payroll_periods_accountant_read ON "hrm_payroll_periods"
  FOR SELECT
  USING ((SELECT public.app_current_role()) = 'ACCOUNTANT');

CREATE POLICY hrm_payslips_accountant_read ON "hrm_payslips"
  FOR SELECT
  USING ((SELECT public.app_current_role()) = 'ACCOUNTANT');

CREATE POLICY hrm_payroll_audits_accountant_read ON "hrm_payroll_audits"
  FOR SELECT
  USING ((SELECT public.app_current_role()) = 'ACCOUNTANT');

-- Grant DML on new tables to least-privilege qsystem_app role
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'qsystem_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
      "workflow_definitions",
      "workflow_definition_steps",
      "flow_requests",
      "flow_approval_steps"
    TO qsystem_app;
  END IF;
END
$$;
