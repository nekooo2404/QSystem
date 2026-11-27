-- CreateTable
CREATE TABLE "hrm_holidays" (
    "id" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "paid_days" INTEGER NOT NULL DEFAULT 1,
    "is_statutory" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "hrm_holidays_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hrm_annual_leave_balances" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "base_days" DOUBLE PRECISION NOT NULL DEFAULT 12,
    "carry_over_days" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "adjusted_days" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "notes" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hrm_annual_leave_balances_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "hrm_holidays_date_key" ON "hrm_holidays"("date");
CREATE INDEX "hrm_holidays_year_date_idx" ON "hrm_holidays"("year", "date");
CREATE UNIQUE INDEX "hrm_annual_leave_balances_user_id_year_key" ON "hrm_annual_leave_balances"("user_id", "year");
CREATE INDEX "hrm_annual_leave_balances_year_idx" ON "hrm_annual_leave_balances"("year");

-- AddForeignKey
ALTER TABLE "hrm_annual_leave_balances" ADD CONSTRAINT "hrm_annual_leave_balances_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
