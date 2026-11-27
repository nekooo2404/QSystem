-- CreateEnum
CREATE TYPE "HrmReviewCycleStatus" AS ENUM ('DRAFT', 'ACTIVE', 'CLOSED');

-- CreateEnum
CREATE TYPE "HrmReviewStatus" AS ENUM ('NOT_STARTED', 'SELF_SUBMITTED', 'MANAGER_REVIEWED', 'FINALIZED');

-- CreateEnum
CREATE TYPE "HrmGoalType" AS ENUM ('KPI', 'OKR');

-- CreateEnum
CREATE TYPE "HrmFeedbackRelationship" AS ENUM ('PEER', 'SUBORDINATE', 'MANAGER', 'CROSS_TEAM');

-- CreateEnum
CREATE TYPE "HrmCourseStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'COMPLETED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "HrmEnrollmentStatus" AS ENUM ('ENROLLED', 'IN_PROGRESS', 'COMPLETED', 'DROPPED');

-- CreateTable
CREATE TABLE "hrm_review_cycles" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "period_label" TEXT NOT NULL,
    "start_date" TEXT NOT NULL,
    "end_date" TEXT NOT NULL,
    "status" "HrmReviewCycleStatus" NOT NULL DEFAULT 'ACTIVE',
    "description" TEXT,
    "created_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hrm_review_cycles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hrm_performance_reviews" (
    "id" TEXT NOT NULL,
    "cycle_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "reviewer_id" TEXT,
    "status" "HrmReviewStatus" NOT NULL DEFAULT 'NOT_STARTED',
    "self_score" DOUBLE PRECISION,
    "manager_score" DOUBLE PRECISION,
    "peer_avg_score" DOUBLE PRECISION,
    "final_score" DOUBLE PRECISION,
    "rating_grade" TEXT,
    "self_comment" TEXT,
    "manager_comment" TEXT,
    "development_plan" TEXT,
    "submitted_at" TIMESTAMP(3),
    "finalized_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hrm_performance_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hrm_performance_goals" (
    "id" TEXT NOT NULL,
    "review_id" TEXT NOT NULL,
    "type" "HrmGoalType" NOT NULL DEFAULT 'KPI',
    "title" TEXT NOT NULL,
    "target_metric" TEXT NOT NULL,
    "weight_pct" INTEGER NOT NULL DEFAULT 25,
    "progress_pct" INTEGER NOT NULL DEFAULT 0,
    "self_score" DOUBLE PRECISION,
    "manager_score" DOUBLE PRECISION,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hrm_performance_goals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hrm_peer_feedbacks" (
    "id" TEXT NOT NULL,
    "review_id" TEXT NOT NULL,
    "from_user_id" TEXT NOT NULL,
    "relationship" "HrmFeedbackRelationship" NOT NULL DEFAULT 'PEER',
    "score" INTEGER NOT NULL,
    "strengths" TEXT NOT NULL,
    "improvements" TEXT,
    "is_anonymous" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "hrm_peer_feedbacks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hrm_training_courses" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'Chuyên môn',
    "instructor" TEXT,
    "format" TEXT NOT NULL DEFAULT 'Online',
    "duration_hours" DOUBLE PRECISION NOT NULL DEFAULT 4,
    "start_date" TEXT,
    "end_date" TEXT,
    "max_seats" INTEGER,
    "description" TEXT NOT NULL,
    "is_mandatory" BOOLEAN NOT NULL DEFAULT false,
    "status" "HrmCourseStatus" NOT NULL DEFAULT 'OPEN',
    "created_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hrm_training_courses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hrm_training_enrollments" (
    "id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "status" "HrmEnrollmentStatus" NOT NULL DEFAULT 'ENROLLED',
    "progress_pct" INTEGER NOT NULL DEFAULT 0,
    "score" DOUBLE PRECISION,
    "certificate_no" TEXT,
    "completed_at" TIMESTAMP(3),
    "notes" TEXT,
    "enrolled_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hrm_training_enrollments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "hrm_review_cycles_status_created_at_idx" ON "hrm_review_cycles"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "hrm_performance_reviews_cycle_id_user_id_key" ON "hrm_performance_reviews"("cycle_id", "user_id");

-- CreateIndex
CREATE INDEX "hrm_performance_reviews_user_id_idx" ON "hrm_performance_reviews"("user_id");

-- CreateIndex
CREATE INDEX "hrm_performance_reviews_reviewer_id_idx" ON "hrm_performance_reviews"("reviewer_id");

-- CreateIndex
CREATE INDEX "hrm_performance_goals_review_id_idx" ON "hrm_performance_goals"("review_id");

-- CreateIndex
CREATE UNIQUE INDEX "hrm_peer_feedbacks_review_id_from_user_id_key" ON "hrm_peer_feedbacks"("review_id", "from_user_id");

-- CreateIndex
CREATE INDEX "hrm_peer_feedbacks_review_id_idx" ON "hrm_peer_feedbacks"("review_id");

-- CreateIndex
CREATE UNIQUE INDEX "hrm_training_courses_code_key" ON "hrm_training_courses"("code");

-- CreateIndex
CREATE INDEX "hrm_training_courses_status_created_at_idx" ON "hrm_training_courses"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "hrm_training_enrollments_course_id_user_id_key" ON "hrm_training_enrollments"("course_id", "user_id");

-- CreateIndex
CREATE INDEX "hrm_training_enrollments_user_id_idx" ON "hrm_training_enrollments"("user_id");

-- AddForeignKey
ALTER TABLE "hrm_review_cycles" ADD CONSTRAINT "hrm_review_cycles_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hrm_performance_reviews" ADD CONSTRAINT "hrm_performance_reviews_cycle_id_fkey" FOREIGN KEY ("cycle_id") REFERENCES "hrm_review_cycles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hrm_performance_reviews" ADD CONSTRAINT "hrm_performance_reviews_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hrm_performance_reviews" ADD CONSTRAINT "hrm_performance_reviews_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hrm_performance_goals" ADD CONSTRAINT "hrm_performance_goals_review_id_fkey" FOREIGN KEY ("review_id") REFERENCES "hrm_performance_reviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hrm_peer_feedbacks" ADD CONSTRAINT "hrm_peer_feedbacks_review_id_fkey" FOREIGN KEY ("review_id") REFERENCES "hrm_performance_reviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hrm_peer_feedbacks" ADD CONSTRAINT "hrm_peer_feedbacks_from_user_id_fkey" FOREIGN KEY ("from_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hrm_training_courses" ADD CONSTRAINT "hrm_training_courses_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hrm_training_enrollments" ADD CONSTRAINT "hrm_training_enrollments_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "hrm_training_courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hrm_training_enrollments" ADD CONSTRAINT "hrm_training_enrollments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
