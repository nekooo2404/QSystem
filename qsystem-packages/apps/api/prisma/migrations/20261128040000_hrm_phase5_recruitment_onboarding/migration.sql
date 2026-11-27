-- CreateEnum
CREATE TYPE "HrmJobStatus" AS ENUM ('OPEN', 'PAUSED', 'CLOSED');

-- CreateEnum
CREATE TYPE "HrmCandidateStage" AS ENUM ('APPLIED', 'SCREENING', 'INTERVIEW', 'OFFER', 'HIRED', 'REJECTED');

-- CreateEnum
CREATE TYPE "HrmInterviewStatus" AS ENUM ('SCHEDULED', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "HrmLifecycleType" AS ENUM ('ONBOARDING', 'OFFBOARDING');

-- CreateEnum
CREATE TYPE "HrmLifecycleStatus" AS ENUM ('IN_PROGRESS', 'COMPLETED', 'CANCELLED');

-- CreateTable
CREATE TABLE "hrm_job_postings" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "department_id" TEXT,
    "employment_type" "HrmContractType" NOT NULL DEFAULT 'FIXED_TERM',
    "headcount" INTEGER NOT NULL DEFAULT 1,
    "salary_min_vnd" INTEGER,
    "salary_max_vnd" INTEGER,
    "location" TEXT,
    "description" TEXT NOT NULL,
    "requirements" TEXT,
    "status" "HrmJobStatus" NOT NULL DEFAULT 'OPEN',
    "deadline" TEXT,
    "hiring_manager_id" TEXT,
    "created_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hrm_job_postings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hrm_candidates" (
    "id" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "source" TEXT,
    "resume_url" TEXT,
    "expected_salary_vnd" INTEGER,
    "stage" "HrmCandidateStage" NOT NULL DEFAULT 'APPLIED',
    "rating" INTEGER,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hrm_candidates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hrm_interviews" (
    "id" TEXT NOT NULL,
    "candidate_id" TEXT NOT NULL,
    "interviewer_id" TEXT NOT NULL,
    "scheduled_at" TIMESTAMP(3) NOT NULL,
    "duration_minutes" INTEGER NOT NULL DEFAULT 60,
    "location" TEXT,
    "round_name" TEXT NOT NULL DEFAULT 'Phỏng vấn chuyên môn',
    "status" "HrmInterviewStatus" NOT NULL DEFAULT 'SCHEDULED',
    "score" INTEGER,
    "feedback" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hrm_interviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hrm_onboarding_plans" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "type" "HrmLifecycleType" NOT NULL DEFAULT 'ONBOARDING',
    "title" TEXT NOT NULL,
    "status" "HrmLifecycleStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "start_date" TEXT NOT NULL,
    "target_date" TEXT,
    "mentor_id" TEXT,
    "notes" TEXT,
    "created_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hrm_onboarding_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hrm_onboarding_tasks" (
    "id" TEXT NOT NULL,
    "plan_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'HR',
    "assignee_id" TEXT,
    "due_date" TEXT,
    "is_done" BOOLEAN NOT NULL DEFAULT false,
    "completed_at" TIMESTAMP(3),
    "completed_by_id" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "hrm_onboarding_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "hrm_job_postings_code_key" ON "hrm_job_postings"("code");

-- CreateIndex
CREATE INDEX "hrm_job_postings_status_created_at_idx" ON "hrm_job_postings"("status", "created_at");

-- CreateIndex
CREATE INDEX "hrm_job_postings_department_id_idx" ON "hrm_job_postings"("department_id");

-- CreateIndex
CREATE INDEX "hrm_candidates_job_id_stage_idx" ON "hrm_candidates"("job_id", "stage");

-- CreateIndex
CREATE INDEX "hrm_candidates_email_idx" ON "hrm_candidates"("email");

-- CreateIndex
CREATE INDEX "hrm_interviews_candidate_id_scheduled_at_idx" ON "hrm_interviews"("candidate_id", "scheduled_at");

-- CreateIndex
CREATE INDEX "hrm_interviews_interviewer_id_scheduled_at_idx" ON "hrm_interviews"("interviewer_id", "scheduled_at");

-- CreateIndex
CREATE INDEX "hrm_onboarding_plans_user_id_type_idx" ON "hrm_onboarding_plans"("user_id", "type");

-- CreateIndex
CREATE INDEX "hrm_onboarding_plans_status_created_at_idx" ON "hrm_onboarding_plans"("status", "created_at");

-- CreateIndex
CREATE INDEX "hrm_onboarding_tasks_plan_id_sort_order_idx" ON "hrm_onboarding_tasks"("plan_id", "sort_order");

-- AddForeignKey
ALTER TABLE "hrm_job_postings" ADD CONSTRAINT "hrm_job_postings_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hrm_job_postings" ADD CONSTRAINT "hrm_job_postings_hiring_manager_id_fkey" FOREIGN KEY ("hiring_manager_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hrm_job_postings" ADD CONSTRAINT "hrm_job_postings_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hrm_candidates" ADD CONSTRAINT "hrm_candidates_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "hrm_job_postings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hrm_interviews" ADD CONSTRAINT "hrm_interviews_candidate_id_fkey" FOREIGN KEY ("candidate_id") REFERENCES "hrm_candidates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hrm_interviews" ADD CONSTRAINT "hrm_interviews_interviewer_id_fkey" FOREIGN KEY ("interviewer_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hrm_onboarding_plans" ADD CONSTRAINT "hrm_onboarding_plans_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hrm_onboarding_plans" ADD CONSTRAINT "hrm_onboarding_plans_mentor_id_fkey" FOREIGN KEY ("mentor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hrm_onboarding_plans" ADD CONSTRAINT "hrm_onboarding_plans_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hrm_onboarding_tasks" ADD CONSTRAINT "hrm_onboarding_tasks_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "hrm_onboarding_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hrm_onboarding_tasks" ADD CONSTRAINT "hrm_onboarding_tasks_assignee_id_fkey" FOREIGN KEY ("assignee_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hrm_onboarding_tasks" ADD CONSTRAINT "hrm_onboarding_tasks_completed_by_id_fkey" FOREIGN KEY ("completed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
