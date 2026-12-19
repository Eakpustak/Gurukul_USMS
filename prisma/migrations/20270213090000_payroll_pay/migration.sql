-- Payroll slice 4 (payroll.md §5, §13 (16)–(19)): sealed bank accounts; how each line was paid.

-- AlterTable
ALTER TABLE "pay_run_lines" ADD COLUMN     "paid_by" UUID,
ADD COLUMN     "paid_mode" TEXT,
ADD COLUMN     "paid_on" DATE,
ADD COLUMN     "paid_ref" TEXT;

-- CreateTable
CREATE TABLE "pay_bank_accounts" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "staff_id" UUID NOT NULL,
    "holder_name" TEXT NOT NULL,
    "account_sealed" TEXT NOT NULL,
    "account_last4" TEXT NOT NULL,
    "ifsc" TEXT NOT NULL,
    "bank_name" TEXT,
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "pay_bank_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "pay_bank_accounts_staff_key" ON "pay_bank_accounts"("school_id", "staff_id");

-- AddForeignKey
ALTER TABLE "pay_bank_accounts" ADD CONSTRAINT "pay_bank_accounts_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "pay_bank_accounts" ADD CONSTRAINT "pay_bank_accounts_fields" CHECK (
  char_length("holder_name") BETWEEN 2 AND 80
  AND "account_last4" ~ '^[0-9]{4}$'
  AND "ifsc" ~ '^[A-Z]{4}0[A-Z0-9]{6}$'
  AND "account_sealed" LIKE 'v1.%'
  AND ("bank_name" IS NULL OR char_length("bank_name") <= 80)
);
REVOKE DELETE ON "pay_bank_accounts" FROM usms_app;
ALTER TABLE "pay_bank_accounts" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "pay_bank_accounts" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());

ALTER TABLE "pay_run_lines" ADD CONSTRAINT "pay_run_lines_paid" CHECK (
  ("paid_mode" IS NULL AND "paid_on" IS NULL AND "paid_ref" IS NULL)
  OR ("paid_mode" IN ('bank', 'cash', 'cheque') AND "paid_on" IS NOT NULL
      AND ("paid_mode" = 'cash' OR char_length("paid_ref") BETWEEN 1 AND 40))
);
