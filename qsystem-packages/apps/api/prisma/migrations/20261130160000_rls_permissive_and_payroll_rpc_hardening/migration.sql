-- P0 Security & RLS Consistency:
-- 1. Ensure tables covered by `tenant_restrictive_rls` also carry explicit
--    PERMISSIVE policies so least-privilege `qsystem_app` can operate normally
--    under PostgreSQL's (ANY permissive AND ALL restrictive) RLS evaluation.
-- 2. Harden `public.app_recompute_payroll_period_totals(TEXT)` to verify active
--    caller identity + tenant boundary + payroll role, lock the period row,
--    block FINALIZED/PAID periods, and mask company-wide salary totals from
--    non-DIRECTOR callers.

-- 1a. projects
DROP POLICY IF EXISTS projects_select ON "projects";
CREATE POLICY projects_select ON "projects"
  FOR SELECT
  USING (true);

DROP POLICY IF EXISTS projects_write ON "projects";
CREATE POLICY projects_write ON "projects"
  FOR ALL
  USING (
    public.app_current_role() = 'DIRECTOR'
    OR owner_id = current_setting('app.current_user_id', true)
  )
  WITH CHECK (
    public.app_current_role() = 'DIRECTOR'
    OR owner_id = current_setting('app.current_user_id', true)
  );

-- 1b. work_packages
DROP POLICY IF EXISTS work_packages_scope ON "work_packages";
CREATE POLICY work_packages_scope ON "work_packages"
  FOR ALL
  USING (
    public.app_current_role() = 'DIRECTOR'
    OR manager_id = current_setting('app.current_user_id', true)
    OR assigned_by_id = current_setting('app.current_user_id', true)
  )
  WITH CHECK (
    public.app_current_role() = 'DIRECTOR'
    OR manager_id = current_setting('app.current_user_id', true)
    OR assigned_by_id = current_setting('app.current_user_id', true)
  );

-- 1c. hrm_payroll_audits
DROP POLICY IF EXISTS hrm_payroll_audits_read ON "hrm_payroll_audits";
CREATE POLICY hrm_payroll_audits_read ON "hrm_payroll_audits"
  FOR SELECT
  USING (public.app_current_role() IN ('DIRECTOR', 'MANAGER'));

DROP POLICY IF EXISTS hrm_payroll_audits_insert ON "hrm_payroll_audits";
CREATE POLICY hrm_payroll_audits_insert ON "hrm_payroll_audits"
  FOR INSERT
  WITH CHECK (
    public.app_current_role() IN ('DIRECTOR', 'MANAGER')
    AND actor_id = current_setting('app.current_user_id', true)
  );

-- 1d. domain_events (restrictive tenant_boundary_domain_events still enforces tenant_id)
DROP POLICY IF EXISTS domain_events_app ON "domain_events";
CREATE POLICY domain_events_app ON "domain_events"
  FOR ALL
  USING (true)
  WITH CHECK (true);

-- 2. Harden SECURITY DEFINER payroll totals RPC
DROP FUNCTION IF EXISTS public.app_recompute_payroll_period_totals(TEXT);

CREATE FUNCTION public.app_recompute_payroll_period_totals(p_period_id TEXT)
RETURNS TABLE (
  total_gross_vnd BIGINT,
  total_net_vnd BIGINT,
  total_employer_ins BIGINT,
  total_pit_tax_vnd BIGINT,
  version INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid TEXT := NULLIF(current_setting('app.current_user_id', true), '');
  v_tenant_id TEXT := COALESCE(NULLIF(current_setting('app.current_tenant_id', true), ''), 'qsystem-default');
  v_role "Role";
  v_dept_type "DepartmentType";
  v_manages_dept BOOLEAN := FALSE;
  v_status "HrmPayrollStatus";
  v_gross BIGINT;
  v_net BIGINT;
  v_er_ins BIGINT;
  v_pit BIGINT;
  v_ver INTEGER;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'PAYROLL_CALLER_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT u.role, d.type
  INTO v_role, v_dept_type
  FROM public.users u
  LEFT JOIN public.departments d ON d.id = u.department_id
  WHERE u.id = v_uid
    AND u.status = 'ACTIVE'
    AND u.tenant_id = v_tenant_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PAYROLL_CALLER_INVALID' USING ERRCODE = '42501';
  END IF;

  IF v_role = 'MANAGER' THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.departments dm
      WHERE dm.manager_id = v_uid
        AND dm.tenant_id = v_tenant_id
    ) INTO v_manages_dept;
  END IF;

  IF NOT (
    v_role = 'DIRECTOR'
    OR (v_role = 'MANAGER' AND (v_manages_dept OR v_dept_type = 'HR'))
  ) THEN
    RAISE EXCEPTION 'PAYROLL_ROLE_FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  SELECT p.status
  INTO v_status
  FROM public.hrm_payroll_periods p
  WHERE p.id = p_period_id
    AND p.tenant_id = v_tenant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PAYROLL_PERIOD_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  IF v_status IN ('FINALIZED', 'PAID') THEN
    RAISE EXCEPTION 'PAYROLL_PERIOD_LOCKED' USING ERRCODE = '55000';
  END IF;

  SELECT
    COALESCE(ROUND(SUM(s.gross_salary_vnd))::BIGINT, 0),
    COALESCE(ROUND(SUM(s.net_salary_vnd))::BIGINT, 0),
    COALESCE(ROUND(SUM(s.er_insurance_total_vnd))::BIGINT, 0),
    COALESCE(ROUND(SUM(s.pit_tax_vnd))::BIGINT, 0)
  INTO v_gross, v_net, v_er_ins, v_pit
  FROM public.hrm_payslips s
  WHERE s.period_id = p_period_id
    AND s.tenant_id = v_tenant_id;

  UPDATE public.hrm_payroll_periods p
  SET total_gross_vnd = v_gross,
      total_net_vnd = v_net,
      total_employer_ins = v_er_ins,
      total_pit_tax_vnd = v_pit,
      version = p.version + 1,
      updated_at = NOW()
  WHERE p.id = p_period_id
    AND p.tenant_id = v_tenant_id
  RETURNING p.total_gross_vnd, p.total_net_vnd, p.total_employer_ins,
            p.total_pit_tax_vnd, p.version
  INTO v_gross, v_net, v_er_ins, v_pit, v_ver;

  -- Limit sensitive company-wide payroll totals returned to non-DIRECTOR callers.
  IF v_role <> 'DIRECTOR' THEN
    RETURN QUERY SELECT NULL::BIGINT, NULL::BIGINT, NULL::BIGINT, NULL::BIGINT, v_ver;
    RETURN;
  END IF;

  RETURN QUERY SELECT v_gross, v_net, v_er_ins, v_pit, v_ver;
END;
$$;

REVOKE ALL ON FUNCTION public.app_recompute_payroll_period_totals(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_recompute_payroll_period_totals(TEXT) TO qsystem_app;
