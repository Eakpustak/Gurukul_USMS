-- Platform billing (ADR-026), slice 2: EakPustak's invoice details and each plan's bill-to.
CREATE TABLE "platform_billing_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "legal_name" TEXT NOT NULL,
    "gstin" TEXT NOT NULL,
    "state_code" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "email" TEXT,
    "gst_rate_bp" INTEGER NOT NULL,
    "sac" TEXT NOT NULL,
    "invoice_prefix" TEXT NOT NULL,
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "platform_billing_settings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "platform_billing_settings_one_row" CHECK ("id" = 1),
    CONSTRAINT "platform_billing_settings_rate" CHECK ("gst_rate_bp" BETWEEN 0 AND 2800),
    CONSTRAINT "platform_billing_settings_gstin_state" CHECK (left("gstin", 2) = "state_code")
);

ALTER TABLE "platform_billing_plans"
    ADD COLUMN "bill_to_name" TEXT,
    ADD COLUMN "bill_to_address" TEXT,
    ADD COLUMN "bill_to_state" TEXT,
    ADD COLUMN "bill_to_gstin" TEXT,
    ADD CONSTRAINT "platform_billing_plans_gstin_state"
        CHECK ("bill_to_gstin" IS NULL OR left("bill_to_gstin", 2) = "bill_to_state");

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'usms_app') THEN
    REVOKE ALL ON "platform_billing_settings" FROM usms_app;
  END IF;
END $$;
