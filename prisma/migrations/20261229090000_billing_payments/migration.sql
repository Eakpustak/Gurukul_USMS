-- Platform billing (ADR-026), slice 4: payments recorded by hand against invoices.
CREATE TABLE "platform_billing_payments" (
    "id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "mode" TEXT NOT NULL,
    "received_on" DATE NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "tds_paise" INTEGER NOT NULL DEFAULT 0,
    "reference" TEXT NOT NULL,
    "bank_name" TEXT,
    "instrument_date" DATE,
    "cleared_on" DATE,
    "note" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "void_reason" TEXT,
    "voided_at" TIMESTAMPTZ,
    "voided_by" UUID,
    "recorded_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "platform_billing_payments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "platform_billing_payments_mode" CHECK ("mode" IN ('bank', 'upi', 'cheque')),
    CONSTRAINT "platform_billing_payments_status" CHECK ("status" IN ('active', 'void')),
    CONSTRAINT "platform_billing_payments_money" CHECK ("amount_paise" >= 0 AND "tds_paise" >= 0 AND "amount_paise" + "tds_paise" > 0),
    CONSTRAINT "platform_billing_payments_cleared" CHECK ("mode" = 'cheque' OR "cleared_on" IS NOT NULL),
    CONSTRAINT "platform_billing_payments_cheque" CHECK ("mode" <> 'cheque' OR ("bank_name" IS NOT NULL AND "instrument_date" IS NOT NULL)),
    CONSTRAINT "platform_billing_payments_void" CHECK (("status" = 'void') = ("void_reason" IS NOT NULL AND "voided_at" IS NOT NULL))
);
CREATE INDEX "platform_billing_payments_invoice_id_idx" ON "platform_billing_payments"("invoice_id");
ALTER TABLE "platform_billing_payments" ADD CONSTRAINT "platform_billing_payments_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "platform_billing_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Payments are records: void them, never delete; a void payment stays as it is.
CREATE FUNCTION platform_billing_payments_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'platform_billing_payments rows are voided, never deleted';
  END IF;
  IF OLD.status = 'void' THEN
    RAISE EXCEPTION 'a void payment can''t change';
  END IF;
  IF NEW.invoice_id <> OLD.invoice_id OR NEW.amount_paise <> OLD.amount_paise
     OR NEW.tds_paise <> OLD.tds_paise OR NEW.mode <> OLD.mode OR NEW.received_on <> OLD.received_on THEN
    RAISE EXCEPTION 'a payment''s amount, mode, date and invoice can''t change: void it and record it again';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER platform_billing_payments_guard
  BEFORE UPDATE OR DELETE ON "platform_billing_payments"
  FOR EACH ROW EXECUTE FUNCTION platform_billing_payments_guard();

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'usms_app') THEN
    REVOKE ALL ON "platform_billing_payments" FROM usms_app;
  END IF;
END $$;
