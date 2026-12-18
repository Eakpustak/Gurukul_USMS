-- Payroll slice 2 (payroll.md §5, §13 (2), (7)–(10)): PF, ESI and PT settings; per-salary opt-outs.

-- AlterTable
ALTER TABLE "pay_salaries" ADD COLUMN     "esi" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "pf" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "pt" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "pay_settings" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "pf_on" BOOLEAN NOT NULL DEFAULT false,
    "pf_employee_bp" INTEGER NOT NULL DEFAULT 1200,
    "pf_employer_bp" INTEGER NOT NULL DEFAULT 1200,
    "pf_ceiling_paise" INTEGER DEFAULT 1500000,
    "pf_head_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "esi_on" BOOLEAN NOT NULL DEFAULT false,
    "esi_employee_bp" INTEGER NOT NULL DEFAULT 75,
    "esi_employer_bp" INTEGER NOT NULL DEFAULT 325,
    "esi_ceiling_paise" INTEGER NOT NULL DEFAULT 2100000,
    "pt_on" BOOLEAN NOT NULL DEFAULT false,
    "pt_slabs" JSONB NOT NULL DEFAULT '[]',
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "pay_settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "pay_settings_school_key" ON "pay_settings"("school_id");

-- AddForeignKey
ALTER TABLE "pay_settings" ADD CONSTRAINT "pay_settings_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "pay_settings" ADD CONSTRAINT "pay_settings_fields" CHECK (
  "pf_employee_bp" BETWEEN 0 AND 10000 AND "pf_employer_bp" BETWEEN 0 AND 10000
  AND "esi_employee_bp" BETWEEN 0 AND 10000 AND "esi_employer_bp" BETWEEN 0 AND 10000
  AND ("pf_ceiling_paise" IS NULL OR "pf_ceiling_paise" BETWEEN 0 AND 100000000)
  AND "esi_ceiling_paise" BETWEEN 0 AND 100000000
  AND jsonb_typeof("pt_slabs") = 'array'
);
REVOKE DELETE ON "pay_settings" FROM usms_app;
ALTER TABLE "pay_settings" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "pay_settings" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
