-- CreateEnum
CREATE TYPE "HrmPayrollStatus" AS ENUM ('DRAFT', 'FINALIZED', 'PAID');

-- CreateTable
CREATE TABLE "hrm_payroll_periods" (
    "id" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "status" "HrmPayrollStatus" NOT NULL DEFAULT 'DRAFT',
    "standard_work_days" INTEGER NOT NULL DEFAULT 22,
    "total_gross_vnd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "total_net_vnd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "total_employer_ins" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "total_pit_tax_vnd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "finalized_by_id" TEXT,
    "finalized_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hrm_payroll_periods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hrm_payslips" (
    "id" TEXT NOT NULL,
    "period_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "employee_code" TEXT,
    "employee_name" TEXT NOT NULL,
    "department_name" TEXT,
    "standard_work_days" INTEGER NOT NULL DEFAULT 22,
    "worked_days" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "base_salary_vnd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "allowance_vnd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "ot_hours" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "ot_weighted_hours" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "overtime_pay_vnd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "bonus_vnd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "gross_salary_vnd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "insurance_base_vnd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "emp_bhxh_vnd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "emp_bhyt_vnd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "emp_bhtn_vnd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "emp_insurance_total_vnd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "er_bhxh_vnd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "er_bhyt_vnd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "er_bhtn_vnd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "er_insurance_total_vnd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "dependents_count" INTEGER NOT NULL DEFAULT 0,
    "personal_deduction_vnd" DOUBLE PRECISION NOT NULL DEFAULT 11000000,
    "dependent_deduction_vnd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "taxable_income_vnd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "pit_tax_vnd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "other_deduction_vnd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "net_salary_vnd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "bank_name" TEXT,
    "bank_account" TEXT,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hrm_payslips_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "hrm_payroll_periods_month_key" ON "hrm_payroll_periods"("month");
CREATE UNIQUE INDEX "hrm_payslips_period_id_user_id_key" ON "hrm_payslips"("period_id", "user_id");
CREATE INDEX "hrm_payslips_user_id_idx" ON "hrm_payslips"("user_id");

-- AddForeignKey
ALTER TABLE "hrm_payslips" ADD CONSTRAINT "hrm_payslips_period_id_fkey" FOREIGN KEY ("period_id") REFERENCES "hrm_payroll_periods"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "hrm_payslips" ADD CONSTRAINT "hrm_payslips_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
