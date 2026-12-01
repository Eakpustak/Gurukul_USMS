-- Fees slice 14: carry a student's balance (dues or advance credit) into the next academic year.

CREATE TABLE "fees_carry_forwards" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "student_id" UUID NOT NULL,
    "from_year_id" UUID NOT NULL,
    "to_year_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "payment_id" UUID NOT NULL,
    "due_id" UUID NOT NULL,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fees_carry_forwards_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "fees_carry_forwards_from_year_id_student_id_idx" ON "fees_carry_forwards"("from_year_id", "student_id");
ALTER TABLE "fees_carry_forwards" ADD CONSTRAINT "fees_carry_forwards_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_carry_forwards" ADD CONSTRAINT "fees_carry_forwards_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_carry_forwards" ADD CONSTRAINT "fees_carry_forwards_from_year_id_fkey" FOREIGN KEY ("from_year_id") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_carry_forwards" ADD CONSTRAINT "fees_carry_forwards_to_year_id_fkey" FOREIGN KEY ("to_year_id") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_carry_forwards" ADD CONSTRAINT "fees_carry_forwards_kind" CHECK ("kind" IN ('dues', 'credit'));
ALTER TABLE "fees_carry_forwards" ADD CONSTRAINT "fees_carry_forwards_amount" CHECK ("amount_paise" > 0);
ALTER TABLE "fees_carry_forwards" ADD CONSTRAINT "fees_carry_forwards_years" CHECK ("from_year_id" <> "to_year_id");

-- Dues: a carried balance is a due of its own (no installment, never fined).
ALTER TABLE "fees_dues" DROP CONSTRAINT "fees_dues_kind";
ALTER TABLE "fees_dues" ADD CONSTRAINT "fees_dues_kind" CHECK (
    "kind" IN ('installment', 'charge', 'carry') AND ("kind" = 'installment') = ("installment_id" IS NOT NULL)
);

-- Payments: a carry moves money between years; it is not a receipt (no number, no collector).
ALTER TABLE "fees_payments" DROP CONSTRAINT "fees_payments_mode";
ALTER TABLE "fees_payments" ADD CONSTRAINT "fees_payments_mode" CHECK ("mode" IN ('cash', 'upi', 'card', 'cheque', 'bank_transfer', 'online', 'carry'));
ALTER TABLE "fees_payments" DROP CONSTRAINT "fees_payments_receipt";
ALTER TABLE "fees_payments" ADD CONSTRAINT "fees_payments_receipt" CHECK (
    CASE WHEN "mode" = 'carry'
      THEN "status" = 'paid' AND "receipt_no" IS NULL AND "collected_by" IS NULL
      ELSE ("status" IN ('paid', 'cancelled')) = ("receipt_no" IS NOT NULL)
    END
);

ALTER TABLE "fees_ledger_entries" DROP CONSTRAINT "fees_ledger_entries_kind";
ALTER TABLE "fees_ledger_entries" ADD CONSTRAINT "fees_ledger_entries_kind" CHECK ("kind" IN ('due', 'payment', 'reversal', 'fine', 'waiver', 'fine_void', 'charge', 'adjustment', 'carry_out', 'carry_in'));

ALTER TABLE "fees_carry_forwards" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "fees_carry_forwards" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
REVOKE UPDATE, DELETE ON "fees_carry_forwards" FROM usms_app;
