-- Fees module slice 5: counter collection, receipts and allocations (docs/modules/fees.md §5).
CREATE TABLE "fees_payments" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "student_id" UUID NOT NULL,
    "academic_year_id" UUID NOT NULL,
    "receipt_no" TEXT,
    "mode" TEXT NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "reference" TEXT,
    "bank_name" TEXT,
    "instrument_date" DATE,
    "note" TEXT,
    "status" TEXT NOT NULL,
    "received_on" DATE NOT NULL,
    "idempotency_key" UUID NOT NULL,
    "collected_by" UUID,
    "paid_at" TIMESTAMPTZ,
    "cleared_by" UUID,
    "bounced_at" TIMESTAMPTZ,
    "bounced_by" UUID,
    "bounce_note" TEXT,
    "cancelled_at" TIMESTAMPTZ,
    "cancelled_by" UUID,
    "cancel_reason" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "fees_payments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "fees_payment_allocations" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "payment_id" UUID NOT NULL,
    "due_id" UUID NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fees_payment_allocations_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "fees_payments_school_id_idempotency_key_key" ON "fees_payments"("school_id", "idempotency_key");
CREATE UNIQUE INDEX "fees_payments_school_id_receipt_no_key" ON "fees_payments"("school_id", "receipt_no") WHERE "receipt_no" IS NOT NULL;
CREATE INDEX "fees_payments_student_id_academic_year_id_idx" ON "fees_payments"("student_id", "academic_year_id");
CREATE INDEX "fees_payments_received_on_idx" ON "fees_payments"("received_on");
CREATE INDEX "fees_payments_status_idx" ON "fees_payments"("status");
CREATE INDEX "fees_payment_allocations_payment_id_idx" ON "fees_payment_allocations"("payment_id");
CREATE INDEX "fees_payment_allocations_due_id_idx" ON "fees_payment_allocations"("due_id");

ALTER TABLE "fees_payments" ADD CONSTRAINT "fees_payments_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_payments" ADD CONSTRAINT "fees_payments_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_payments" ADD CONSTRAINT "fees_payments_academic_year_id_fkey" FOREIGN KEY ("academic_year_id") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_payment_allocations" ADD CONSTRAINT "fees_payment_allocations_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_payment_allocations" ADD CONSTRAINT "fees_payment_allocations_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "fees_payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_payment_allocations" ADD CONSTRAINT "fees_payment_allocations_due_id_fkey" FOREIGN KEY ("due_id") REFERENCES "fees_dues"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "fees_payments" ADD CONSTRAINT "fees_payments_mode" CHECK ("mode" IN ('cash', 'upi', 'card', 'cheque', 'bank_transfer'));
ALTER TABLE "fees_payments" ADD CONSTRAINT "fees_payments_status" CHECK ("status" IN ('pending', 'paid', 'bounced', 'cancelled'));
ALTER TABLE "fees_payments" ADD CONSTRAINT "fees_payments_amount" CHECK ("amount_paise" BETWEEN 1 AND 1000000000);
-- A receipt number exists exactly for payments that counted (paid, or paid then cancelled).
ALTER TABLE "fees_payments" ADD CONSTRAINT "fees_payments_receipt" CHECK (
    ("status" IN ('paid', 'cancelled')) = ("receipt_no" IS NOT NULL)
);
ALTER TABLE "fees_payment_allocations" ADD CONSTRAINT "fees_payment_allocations_amount" CHECK ("amount_paise" > 0);

ALTER TABLE "fees_ledger_entries" DROP CONSTRAINT "fees_ledger_entries_kind";
ALTER TABLE "fees_ledger_entries" ADD CONSTRAINT "fees_ledger_entries_kind" CHECK ("kind" IN ('due', 'payment', 'reversal'));

-- What was paid, by whom and against which number never changes; only the status moves on.
CREATE OR REPLACE FUNCTION fees_payments_guard() RETURNS trigger AS $$
BEGIN
  IF NEW.amount_paise <> OLD.amount_paise OR NEW.student_id <> OLD.student_id
     OR NEW.academic_year_id <> OLD.academic_year_id OR NEW.mode <> OLD.mode
     OR (OLD.receipt_no IS NOT NULL AND NEW.receipt_no IS DISTINCT FROM OLD.receipt_no) THEN
    RAISE EXCEPTION 'fees_payments: amount, student, year, mode and receipt number are fixed' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER fees_payments_fixed BEFORE UPDATE ON "fees_payments" FOR EACH ROW EXECUTE FUNCTION fees_payments_guard();

ALTER TABLE "fees_payments" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "fees_payments" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "fees_payment_allocations" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "fees_payment_allocations" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());

-- Payments are never deleted; allocations are never changed or deleted (request role).
REVOKE DELETE ON "fees_payments" FROM usms_app;
REVOKE UPDATE, DELETE ON "fees_payment_allocations" FROM usms_app;
