-- Fees slice 15: refunds of advance credit (docs/modules/fees.md §5).

CREATE TABLE "fees_credit_refunds" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "student_id" UUID NOT NULL,
    "academic_year_id" UUID NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "mode" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "due_id" UUID,
    "cash_out_id" UUID,
    "reference" TEXT,
    "requested_by" UUID,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ,
    "decision_note" TEXT,
    "paid_by" UUID,
    "paid_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "fees_credit_refunds_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "fees_credit_refunds_due_id_key" ON "fees_credit_refunds"("due_id");
CREATE UNIQUE INDEX "fees_credit_refunds_cash_out_id_key" ON "fees_credit_refunds"("cash_out_id");
CREATE INDEX "fees_credit_refunds_status_created_at_idx" ON "fees_credit_refunds"("status", "created_at");
CREATE INDEX "fees_credit_refunds_student_id_academic_year_id_idx" ON "fees_credit_refunds"("student_id", "academic_year_id");
ALTER TABLE "fees_credit_refunds" ADD CONSTRAINT "fees_credit_refunds_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_credit_refunds" ADD CONSTRAINT "fees_credit_refunds_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_credit_refunds" ADD CONSTRAINT "fees_credit_refunds_academic_year_id_fkey" FOREIGN KEY ("academic_year_id") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_credit_refunds" ADD CONSTRAINT "fees_credit_refunds_due_id_fkey" FOREIGN KEY ("due_id") REFERENCES "fees_dues"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "fees_credit_refunds" ADD CONSTRAINT "fees_credit_refunds_mode" CHECK ("mode" IN ('cash', 'bank_transfer'));
ALTER TABLE "fees_credit_refunds" ADD CONSTRAINT "fees_credit_refunds_status" CHECK ("status" IN ('pending', 'approved', 'paid', 'rejected', 'cancelled'));
ALTER TABLE "fees_credit_refunds" ADD CONSTRAINT "fees_credit_refunds_amount" CHECK ("amount_paise" BETWEEN 1 AND 1000000000);
-- Approved and paid refunds hold their credit in a refund due; a paid transfer has a reference,
-- a paid cash refund its cash out.
ALTER TABLE "fees_credit_refunds" ADD CONSTRAINT "fees_credit_refunds_held" CHECK (
    ("status" IN ('approved', 'paid')) <= ("due_id" IS NOT NULL)
    AND ("status" = 'paid') = ("paid_at" IS NOT NULL)
    AND ("status" <> 'paid' OR "mode" <> 'bank_transfer' OR "reference" IS NOT NULL)
    AND ("status" <> 'paid' OR "mode" <> 'cash' OR "cash_out_id" IS NOT NULL)
);

ALTER TABLE "fees_dues" DROP CONSTRAINT "fees_dues_kind";
ALTER TABLE "fees_dues" ADD CONSTRAINT "fees_dues_kind" CHECK (
    "kind" IN ('installment', 'charge', 'carry', 'refund') AND ("kind" = 'installment') = ("installment_id" IS NOT NULL)
);
ALTER TABLE "fees_cash_outs" DROP CONSTRAINT "fees_cash_outs_kind";
ALTER TABLE "fees_cash_outs" ADD CONSTRAINT "fees_cash_outs_kind" CHECK ("kind" IN ('handover', 'bank_deposit', 'refund'));
ALTER TABLE "fees_ledger_entries" DROP CONSTRAINT "fees_ledger_entries_kind";
ALTER TABLE "fees_ledger_entries" ADD CONSTRAINT "fees_ledger_entries_kind" CHECK ("kind" IN ('due', 'payment', 'reversal', 'fine', 'waiver', 'fine_void', 'charge', 'adjustment', 'carry_out', 'carry_in', 'refund'));

ALTER TABLE "fees_credit_refunds" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "fees_credit_refunds" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
REVOKE DELETE ON "fees_credit_refunds" FROM usms_app;
