-- Replace floating-point payroll persistence with exact numeric types.

ALTER TABLE "hrm_work_shifts"
  ALTER COLUMN "standard_hours" TYPE NUMERIC(5,2) USING ROUND("standard_hours"::numeric, 2);
ALTER TABLE "hrm_overtime_requests"
  ALTER COLUMN "multiplier" TYPE NUMERIC(5,2) USING ROUND("multiplier"::numeric, 2);
ALTER TABLE "hrm_annual_leave_balances"
  ALTER COLUMN "base_days" TYPE NUMERIC(8,2) USING ROUND("base_days"::numeric, 2),
  ALTER COLUMN "carry_over_days" TYPE NUMERIC(8,2) USING ROUND("carry_over_days"::numeric, 2),
  ALTER COLUMN "adjusted_days" TYPE NUMERIC(8,2) USING ROUND("adjusted_days"::numeric, 2);

ALTER TABLE "hrm_payroll_periods"
  ALTER COLUMN "total_gross_vnd" TYPE BIGINT USING ROUND("total_gross_vnd")::BIGINT,
  ALTER COLUMN "total_net_vnd" TYPE BIGINT USING ROUND("total_net_vnd")::BIGINT,
  ALTER COLUMN "total_employer_ins" TYPE BIGINT USING ROUND("total_employer_ins")::BIGINT,
  ALTER COLUMN "total_pit_tax_vnd" TYPE BIGINT USING ROUND("total_pit_tax_vnd")::BIGINT;

ALTER TABLE "hrm_payslips"
  ALTER COLUMN "worked_days" TYPE NUMERIC(8,2) USING ROUND("worked_days"::numeric, 2),
  ALTER COLUMN "ot_hours" TYPE NUMERIC(8,2) USING ROUND("ot_hours"::numeric, 2),
  ALTER COLUMN "ot_weighted_hours" TYPE NUMERIC(8,2) USING ROUND("ot_weighted_hours"::numeric, 2),
  ALTER COLUMN "base_salary_vnd" TYPE BIGINT USING ROUND("base_salary_vnd")::BIGINT,
  ALTER COLUMN "allowance_vnd" TYPE BIGINT USING ROUND("allowance_vnd")::BIGINT,
  ALTER COLUMN "overtime_pay_vnd" TYPE BIGINT USING ROUND("overtime_pay_vnd")::BIGINT,
  ALTER COLUMN "bonus_vnd" TYPE BIGINT USING ROUND("bonus_vnd")::BIGINT,
  ALTER COLUMN "gross_salary_vnd" TYPE BIGINT USING ROUND("gross_salary_vnd")::BIGINT,
  ALTER COLUMN "insurance_base_vnd" TYPE BIGINT USING ROUND("insurance_base_vnd")::BIGINT,
  ALTER COLUMN "emp_bhxh_vnd" TYPE BIGINT USING ROUND("emp_bhxh_vnd")::BIGINT,
  ALTER COLUMN "emp_bhyt_vnd" TYPE BIGINT USING ROUND("emp_bhyt_vnd")::BIGINT,
  ALTER COLUMN "emp_bhtn_vnd" TYPE BIGINT USING ROUND("emp_bhtn_vnd")::BIGINT,
  ALTER COLUMN "emp_insurance_total_vnd" TYPE BIGINT USING ROUND("emp_insurance_total_vnd")::BIGINT,
  ALTER COLUMN "er_bhxh_vnd" TYPE BIGINT USING ROUND("er_bhxh_vnd")::BIGINT,
  ALTER COLUMN "er_bhyt_vnd" TYPE BIGINT USING ROUND("er_bhyt_vnd")::BIGINT,
  ALTER COLUMN "er_bhtn_vnd" TYPE BIGINT USING ROUND("er_bhtn_vnd")::BIGINT,
  ALTER COLUMN "er_insurance_total_vnd" TYPE BIGINT USING ROUND("er_insurance_total_vnd")::BIGINT,
  ALTER COLUMN "personal_deduction_vnd" TYPE BIGINT USING ROUND("personal_deduction_vnd")::BIGINT,
  ALTER COLUMN "dependent_deduction_vnd" TYPE BIGINT USING ROUND("dependent_deduction_vnd")::BIGINT,
  ALTER COLUMN "taxable_income_vnd" TYPE BIGINT USING ROUND("taxable_income_vnd")::BIGINT,
  ALTER COLUMN "pit_tax_vnd" TYPE BIGINT USING ROUND("pit_tax_vnd")::BIGINT,
  ALTER COLUMN "other_deduction_vnd" TYPE BIGINT USING ROUND("other_deduction_vnd")::BIGINT,
  ALTER COLUMN "net_salary_vnd" TYPE BIGINT USING ROUND("net_salary_vnd")::BIGINT;
