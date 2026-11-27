-- CreateEnum
CREATE TYPE "HrmOvertimeDayType" AS ENUM ('WEEKDAY', 'WEEKEND', 'HOLIDAY');

-- CreateEnum
CREATE TYPE "HrmRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "hrm_work_shifts" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "start_time" TEXT NOT NULL,
    "end_time" TEXT NOT NULL,
    "break_minutes" INTEGER NOT NULL DEFAULT 60,
    "grace_late_minutes" INTEGER NOT NULL DEFAULT 10,
    "standard_hours" DOUBLE PRECISION NOT NULL DEFAULT 8.0,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hrm_work_shifts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hrm_overtime_requests" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "start_time" TEXT NOT NULL,
    "end_time" TEXT NOT NULL,
    "minutes" INTEGER NOT NULL,
    "day_type" "HrmOvertimeDayType" NOT NULL DEFAULT 'WEEKDAY',
    "multiplier" DOUBLE PRECISION NOT NULL DEFAULT 1.5,
    "reason" TEXT NOT NULL,
    "status" "HrmRequestStatus" NOT NULL DEFAULT 'PENDING',
    "reviewer_id" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "review_note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hrm_overtime_requests_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "attendance_records"
    ADD COLUMN "shift_id" TEXT,
    ADD COLUMN "late_minutes" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "early_leave_minutes" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "worked_minutes" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "overtime_minutes" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "hrm_employee_profiles"
    ADD COLUMN "default_shift_id" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "hrm_work_shifts_name_key" ON "hrm_work_shifts"("name");
CREATE INDEX "hrm_overtime_requests_user_id_date_idx" ON "hrm_overtime_requests"("user_id", "date");
CREATE INDEX "hrm_overtime_requests_status_date_idx" ON "hrm_overtime_requests"("status", "date");

-- AddForeignKey
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_shift_id_fkey" FOREIGN KEY ("shift_id") REFERENCES "hrm_work_shifts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "hrm_employee_profiles" ADD CONSTRAINT "hrm_employee_profiles_default_shift_id_fkey" FOREIGN KEY ("default_shift_id") REFERENCES "hrm_work_shifts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "hrm_overtime_requests" ADD CONSTRAINT "hrm_overtime_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "hrm_overtime_requests" ADD CONSTRAINT "hrm_overtime_requests_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
