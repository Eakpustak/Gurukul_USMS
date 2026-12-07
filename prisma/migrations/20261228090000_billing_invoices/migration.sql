-- Platform billing (ADR-026), slice 3: GST invoices raised on each school's count date.
-- No FK to schools: invoices outlive a purged school (GST records kept ~6 years).
CREATE TABLE "platform_billing_invoices" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "financial_year" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "school_id" UUID NOT NULL,
    "school_slug" TEXT NOT NULL,
    "school_name" TEXT NOT NULL,
    "count_date" DATE NOT NULL,
    "issued_on" DATE NOT NULL,
    "due_on" DATE NOT NULL,
    "students" INTEGER NOT NULL,
    "supplier" JSONB NOT NULL,
    "bill_to" JSONB NOT NULL,
    "sac" TEXT NOT NULL,
    "gst_rate_bp" INTEGER NOT NULL,
    "lines" JSONB NOT NULL,
    "taxable_paise" INTEGER NOT NULL,
    "cgst_paise" INTEGER NOT NULL,
    "sgst_paise" INTEGER NOT NULL,
    "igst_paise" INTEGER NOT NULL,
    "round_off_paise" INTEGER NOT NULL,
    "total_paise" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "platform_billing_invoices_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "platform_billing_invoices_number_len" CHECK (char_length("number") <= 16),
    CONSTRAINT "platform_billing_invoices_students" CHECK ("students" >= 0),
    CONSTRAINT "platform_billing_invoices_money" CHECK (
        "taxable_paise" >= 0 AND "cgst_paise" >= 0 AND "sgst_paise" >= 0 AND "igst_paise" >= 0
        AND "total_paise" = "taxable_paise" + "cgst_paise" + "sgst_paise" + "igst_paise" + "round_off_paise"
        AND "total_paise" % 100 = 0),
    CONSTRAINT "platform_billing_invoices_tax_kind" CHECK ("igst_paise" = 0 OR ("cgst_paise" = 0 AND "sgst_paise" = 0)),
    CONSTRAINT "platform_billing_invoices_due" CHECK ("due_on" >= "issued_on")
);
CREATE UNIQUE INDEX "platform_billing_invoices_number_key" ON "platform_billing_invoices"("number");
CREATE UNIQUE INDEX "platform_billing_invoices_school_id_count_date_key" ON "platform_billing_invoices"("school_id", "count_date");
CREATE UNIQUE INDEX "platform_billing_invoices_financial_year_seq_key" ON "platform_billing_invoices"("financial_year", "seq");
CREATE INDEX "platform_billing_invoices_issued_on_idx" ON "platform_billing_invoices"("issued_on");

-- Invoices are records: never edited or removed by the app.
CREATE FUNCTION platform_billing_invoices_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'platform_billing_invoices is append-only';
END $$;
CREATE TRIGGER platform_billing_invoices_frozen
  BEFORE UPDATE OR DELETE ON "platform_billing_invoices"
  FOR EACH ROW EXECUTE FUNCTION platform_billing_invoices_frozen();

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'usms_app') THEN
    REVOKE ALL ON "platform_billing_invoices" FROM usms_app;
  END IF;
END $$;
