-- Payroll slice 3 (payroll.md §5, §13 (11)–(15)): the monthly run and its lines.

-- CreateTable
CREATE TABLE "pay_runs" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "month" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "prepared_by" UUID,
    "prepared_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approved_by" UUID,
    "approved_at" TIMESTAMPTZ,
    "reopen_reason" TEXT,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "pay_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pay_run_lines" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "run_id" UUID NOT NULL,
    "staff_id" UUID NOT NULL,
    "salary_id" UUID NOT NULL,
    "staff_name" TEXT NOT NULL,
    "designation" TEXT NOT NULL,
    "employee_code" TEXT NOT NULL,
    "days_in_month" INTEGER NOT NULL,
    "unpaid_halves" INTEGER NOT NULL DEFAULT 0,
    "items" JSONB NOT NULL,
    "gross_paise" INTEGER NOT NULL,
    "lwp_paise" INTEGER NOT NULL,
    "earned_paise" INTEGER NOT NULL,
    "pf_wages_paise" INTEGER NOT NULL,
    "pf_paise" INTEGER NOT NULL,
    "pf_employer_paise" INTEGER NOT NULL,
    "esi_paise" INTEGER NOT NULL,
    "esi_employer_paise" INTEGER NOT NULL,
    "pt_paise" INTEGER NOT NULL,
    "pt_typed" BOOLEAN NOT NULL DEFAULT false,
    "tds_paise" INTEGER NOT NULL DEFAULT 0,
    "deductions_paise" INTEGER NOT NULL,
    "net_paise" INTEGER NOT NULL,
    "note" TEXT,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "pay_run_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "pay_runs_month_key" ON "pay_runs"("school_id", "month");

-- CreateIndex
CREATE INDEX "pay_run_lines_school_id_staff_id_idx" ON "pay_run_lines"("school_id", "staff_id");

-- CreateIndex
CREATE UNIQUE INDEX "pay_run_lines_staff_key" ON "pay_run_lines"("run_id", "staff_id");

-- AddForeignKey
ALTER TABLE "pay_runs" ADD CONSTRAINT "pay_runs_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_run_lines" ADD CONSTRAINT "pay_run_lines_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_run_lines" ADD CONSTRAINT "pay_run_lines_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "pay_runs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "pay_runs" ADD CONSTRAINT "pay_runs_fields" CHECK (
  EXTRACT(DAY FROM "month") = 1
  AND "status" IN ('draft', 'approved', 'paid')
  AND ("status" = 'draft' OR ("approved_by" IS NOT NULL AND "approved_at" IS NOT NULL))
  AND ("reopen_reason" IS NULL OR char_length("reopen_reason") BETWEEN 3 AND 300)
);
ALTER TABLE "pay_run_lines" ADD CONSTRAINT "pay_run_lines_fields" CHECK (
  "days_in_month" BETWEEN 28 AND 31
  AND "unpaid_halves" BETWEEN 0 AND "days_in_month" * 2
  AND "lwp_paise" = "gross_paise" - "earned_paise"
  AND "net_paise" = "earned_paise" - "deductions_paise"
  AND "tds_paise" >= 0 AND "pt_paise" >= 0
  AND jsonb_typeof("items") = 'array'
  AND ("note" IS NULL OR char_length("note") <= 200)
);
-- Lines are worked out again only while the run is a draft (the service checks; history in the audit log).
REVOKE DELETE ON "pay_runs" FROM usms_app;
ALTER TABLE "pay_runs" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "pay_runs" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "pay_run_lines" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "pay_run_lines" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
