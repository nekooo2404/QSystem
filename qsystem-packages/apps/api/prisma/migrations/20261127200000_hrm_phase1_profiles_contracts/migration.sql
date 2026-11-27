-- CreateEnum
CREATE TYPE "HrmContractType" AS ENUM ('PROBATION', 'FIXED_TERM', 'INDEFINITE', 'SEASONAL');

-- CreateEnum
CREATE TYPE "HrmContractStatus" AS ENUM ('ACTIVE', 'EXPIRED', 'TERMINATED');

-- CreateTable
CREATE TABLE "hrm_employee_profiles" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "employee_code" TEXT,
    "phone" TEXT,
    "national_id" TEXT,
    "national_id_issued_at" DATE,
    "national_id_issued_place" TEXT,
    "tax_code" TEXT,
    "social_insurance_no" TEXT,
    "bank_name" TEXT,
    "bank_account" TEXT,
    "bank_branch" TEXT,
    "permanent_address" TEXT,
    "current_address" TEXT,
    "emergency_contact_name" TEXT,
    "emergency_contact_phone" TEXT,
    "hire_date" DATE,
    "dependents_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hrm_employee_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hrm_contracts" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "contract_no" TEXT NOT NULL,
    "type" "HrmContractType" NOT NULL DEFAULT 'FIXED_TERM',
    "status" "HrmContractStatus" NOT NULL DEFAULT 'ACTIVE',
    "start_date" DATE NOT NULL,
    "end_date" DATE,
    "base_salary_vnd" INTEGER NOT NULL,
    "allowance_vnd" INTEGER NOT NULL DEFAULT 0,
    "work_location" TEXT,
    "notes" TEXT,
    "created_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hrm_contracts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hrm_documents" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'OTHER',
    "file_url" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "mime_type" TEXT,
    "size_bytes" INTEGER,
    "uploaded_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "hrm_documents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "hrm_employee_profiles_user_id_key" ON "hrm_employee_profiles"("user_id");
CREATE UNIQUE INDEX "hrm_employee_profiles_employee_code_key" ON "hrm_employee_profiles"("employee_code");
CREATE INDEX "hrm_contracts_user_id_status_idx" ON "hrm_contracts"("user_id", "status");
CREATE INDEX "hrm_documents_user_id_created_at_idx" ON "hrm_documents"("user_id", "created_at");

-- AddForeignKey
ALTER TABLE "hrm_employee_profiles" ADD CONSTRAINT "hrm_employee_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "hrm_contracts" ADD CONSTRAINT "hrm_contracts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "hrm_documents" ADD CONSTRAINT "hrm_documents_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
