-- Platform billing (ADR-026), slice 5: an operator can give one school longer to pay an invoice.
-- Invoices are append-only, so the later date is its own row; the newest row is the one in force.
CREATE TABLE "platform_billing_extensions" (
    "id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "pay_by" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "platform_billing_extensions_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "platform_billing_extensions_invoice_id_created_at_idx" ON "platform_billing_extensions"("invoice_id", "created_at");
ALTER TABLE "platform_billing_extensions" ADD CONSTRAINT "platform_billing_extensions_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "platform_billing_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION platform_billing_extensions_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'platform_billing_extensions is append-only: add a new date instead';
END $$;
CREATE TRIGGER platform_billing_extensions_guard
  BEFORE UPDATE OR DELETE ON "platform_billing_extensions"
  FOR EACH ROW EXECUTE FUNCTION platform_billing_extensions_guard();

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'usms_app') THEN
    REVOKE ALL ON "platform_billing_extensions" FROM usms_app;
  END IF;
END $$;
