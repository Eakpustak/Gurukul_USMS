-- Fees slice 16: opening balances from the school's old register (docs/modules/fees.md §5).

CREATE TABLE "fees_opening_batches" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "academic_year_id" UUID NOT NULL,
    "due_on" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "job_id" UUID NOT NULL,
    "file_sha256" TEXT NOT NULL,
    "requested_by" UUID,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ,
    "decision_note" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "fees_opening_batches_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "fees_opening_balances" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "batch_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "academic_year_id" UUID NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "note" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "due_id" UUID,
    "payment_id" UUID,
    "row" INTEGER NOT NULL,

    CONSTRAINT "fees_opening_balances_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "fees_opening_batches_status_created_at_idx" ON "fees_opening_batches"("status", "created_at");
CREATE INDEX "fees_opening_balances_batch_id_idx" ON "fees_opening_balances"("batch_id");
CREATE INDEX "fees_opening_balances_student_id_academic_year_id_idx" ON "fees_opening_balances"("student_id", "academic_year_id");
-- Once per student and year.
CREATE UNIQUE INDEX "fees_opening_balances_applied_once" ON "fees_opening_balances"("school_id", "student_id", "academic_year_id") WHERE "status" = 'applied';

ALTER TABLE "fees_opening_batches" ADD CONSTRAINT "fees_opening_batches_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_opening_batches" ADD CONSTRAINT "fees_opening_batches_academic_year_id_fkey" FOREIGN KEY ("academic_year_id") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_opening_balances" ADD CONSTRAINT "fees_opening_balances_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_opening_balances" ADD CONSTRAINT "fees_opening_balances_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "fees_opening_batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_opening_balances" ADD CONSTRAINT "fees_opening_balances_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "fees_opening_batches" ADD CONSTRAINT "fees_opening_batches_status" CHECK ("status" IN ('pending', 'approved', 'rejected', 'cancelled'));
ALTER TABLE "fees_opening_balances" ADD CONSTRAINT "fees_opening_balances_status" CHECK ("status" IN ('pending', 'applied', 'skipped'));
ALTER TABLE "fees_opening_balances" ADD CONSTRAINT "fees_opening_balances_amount" CHECK ("amount_paise" <> 0 AND "amount_paise" BETWEEN -100000000 AND 100000000);
ALTER TABLE "fees_opening_balances" ADD CONSTRAINT "fees_opening_balances_applied" CHECK (
    ("status" = 'applied') = (("amount_paise" > 0 AND "due_id" IS NOT NULL) OR ("amount_paise" < 0 AND "payment_id" IS NOT NULL))
);

-- Owed: an "Opening balance" due (no installment, never fined). Credit: an opening payment
-- (no receipt, no collector), like a carry.
ALTER TABLE "fees_dues" DROP CONSTRAINT "fees_dues_kind";
ALTER TABLE "fees_dues" ADD CONSTRAINT "fees_dues_kind" CHECK (
    "kind" IN ('installment', 'charge', 'carry', 'refund', 'opening') AND ("kind" = 'installment') = ("installment_id" IS NOT NULL)
);
ALTER TABLE "fees_payments" DROP CONSTRAINT "fees_payments_mode";
ALTER TABLE "fees_payments" ADD CONSTRAINT "fees_payments_mode" CHECK ("mode" IN ('cash', 'upi', 'card', 'cheque', 'bank_transfer', 'online', 'carry', 'opening'));
ALTER TABLE "fees_payments" DROP CONSTRAINT "fees_payments_receipt";
ALTER TABLE "fees_payments" ADD CONSTRAINT "fees_payments_receipt" CHECK (
    CASE WHEN "mode" IN ('carry', 'opening')
      THEN "status" = 'paid' AND "receipt_no" IS NULL AND "collected_by" IS NULL
      ELSE ("status" IN ('paid', 'cancelled')) = ("receipt_no" IS NOT NULL)
    END
);
ALTER TABLE "fees_ledger_entries" DROP CONSTRAINT "fees_ledger_entries_kind";
ALTER TABLE "fees_ledger_entries" ADD CONSTRAINT "fees_ledger_entries_kind" CHECK ("kind" IN ('due', 'payment', 'reversal', 'fine', 'waiver', 'fine_void', 'charge', 'adjustment', 'carry_out', 'carry_in', 'refund', 'opening'));

ALTER TABLE "fees_opening_batches" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "fees_opening_batches" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "fees_opening_balances" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "fees_opening_balances" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
REVOKE DELETE ON "fees_opening_batches" FROM usms_app;
REVOKE DELETE ON "fees_opening_balances" FROM usms_app;
