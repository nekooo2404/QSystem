-- P0 Payroll Consistency (Section 3.1):
-- Recompute company-wide payroll period totals inside PostgreSQL using
-- SECURITY DEFINER so that a department MANAGER editing or generating
-- payslips within their RLS scope NEVER overwrites `hrm_payroll_periods`
-- totals with a partial department sum.
CREATE OR REPLACE FUNCTION app_recompute_payroll_period_totals(p_period_id TEXT)
RETURNS TABLE (
  total_gross_vnd DOUBLE PRECISION,
  total_net_vnd DOUBLE PRECISION,
  total_employer_ins DOUBLE PRECISION,
  total_pit_tax_vnd DOUBLE PRECISION,
  version INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_gross DOUBLE PRECISION;
  v_net DOUBLE PRECISION;
  v_er_ins DOUBLE PRECISION;
  v_pit DOUBLE PRECISION;
  v_ver INTEGER;
BEGIN
  SELECT
    COALESCE(ROUND(SUM(gross_salary_vnd))::DOUBLE PRECISION, 0),
    COALESCE(ROUND(SUM(net_salary_vnd))::DOUBLE PRECISION, 0),
    COALESCE(ROUND(SUM(er_insurance_total_vnd))::DOUBLE PRECISION, 0),
    COALESCE(ROUND(SUM(pit_tax_vnd))::DOUBLE PRECISION, 0)
  INTO v_gross, v_net, v_er_ins, v_pit
  FROM hrm_payslips
  WHERE period_id = p_period_id;

  UPDATE hrm_payroll_periods
  SET
    total_gross_vnd = v_gross,
    total_net_vnd = v_net,
    total_employer_ins = v_er_ins,
    total_pit_tax_vnd = v_pit,
    version = hrm_payroll_periods.version + 1,
    updated_at = NOW()
  WHERE id = p_period_id
  RETURNING
    hrm_payroll_periods.total_gross_vnd,
    hrm_payroll_periods.total_net_vnd,
    hrm_payroll_periods.total_employer_ins,
    hrm_payroll_periods.total_pit_tax_vnd,
    hrm_payroll_periods.version
  INTO v_gross, v_net, v_er_ins, v_pit, v_ver;

  RETURN QUERY SELECT v_gross, v_net, v_er_ins, v_pit, v_ver;
END;
$$;

GRANT EXECUTE ON FUNCTION app_recompute_payroll_period_totals(TEXT) TO qsystem_app;
