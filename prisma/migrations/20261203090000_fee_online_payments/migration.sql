-- Fees slice 11: online payments through the school's gateway (docs/modules/fees.md §5, ADR-023).

-- AlterTable
ALTER TABLE "fees_payments" ADD COLUMN     "fee_paise" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "gateway" TEXT,
ADD COLUMN     "gateway_method" TEXT;

-- CreateTable
CREATE TABLE "fees_gateway_accounts" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "provider" TEXT NOT NULL,
    "key_id" TEXT NOT NULL,
    "key_secret_enc" TEXT,
    "webhook_secret_enc" TEXT,
    "online_fee" JSONB,
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "fees_gateway_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fees_online_orders" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "student_id" UUID NOT NULL,
    "academic_year_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "idempotency_key" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "provider_order_id" TEXT NOT NULL,
    "installments" JSONB NOT NULL,
    "dues_paise" INTEGER NOT NULL,
    "fee_paise" INTEGER NOT NULL,
    "total_paise" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'created',
    "provider_payment_id" TEXT,
    "payment_id" UUID,
    "failure_reason" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paid_at" TIMESTAMPTZ,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "fees_online_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fees_gateway_events" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "provider" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "received_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMPTZ,
    "error" TEXT,

    CONSTRAINT "fees_gateway_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fees_refunds" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "payment_id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'requested',
    "provider_refund_id" TEXT,
    "failure_reason" TEXT,
    "requested_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "fees_refunds_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "fees_gateway_accounts_school_id_key" ON "fees_gateway_accounts"("school_id");

-- CreateIndex
CREATE UNIQUE INDEX "fees_online_orders_payment_id_key" ON "fees_online_orders"("payment_id");

-- CreateIndex
CREATE INDEX "fees_online_orders_student_id_created_at_idx" ON "fees_online_orders"("student_id", "created_at");

-- CreateIndex
CREATE INDEX "fees_online_orders_status_created_at_idx" ON "fees_online_orders"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "fees_online_orders_school_id_idempotency_key_key" ON "fees_online_orders"("school_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "fees_online_orders_provider_provider_order_id_key" ON "fees_online_orders"("provider", "provider_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "fees_gateway_events_school_id_provider_event_id_key" ON "fees_gateway_events"("school_id", "provider", "event_id");

-- CreateIndex
CREATE UNIQUE INDEX "fees_refunds_payment_id_key" ON "fees_refunds"("payment_id");

-- CreateIndex
CREATE UNIQUE INDEX "fees_refunds_provider_refund_id_key" ON "fees_refunds"("provider_refund_id");

-- CreateIndex
CREATE INDEX "fees_refunds_status_idx" ON "fees_refunds"("status");

-- AddForeignKey
ALTER TABLE "fees_gateway_accounts" ADD CONSTRAINT "fees_gateway_accounts_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fees_online_orders" ADD CONSTRAINT "fees_online_orders_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fees_online_orders" ADD CONSTRAINT "fees_online_orders_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fees_online_orders" ADD CONSTRAINT "fees_online_orders_academic_year_id_fkey" FOREIGN KEY ("academic_year_id") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fees_online_orders" ADD CONSTRAINT "fees_online_orders_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "fees_payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fees_gateway_events" ADD CONSTRAINT "fees_gateway_events_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fees_refunds" ADD CONSTRAINT "fees_refunds_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fees_refunds" ADD CONSTRAINT "fees_refunds_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "fees_payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Checks
ALTER TABLE "fees_payments" DROP CONSTRAINT "fees_payments_mode";
ALTER TABLE "fees_payments" ADD CONSTRAINT "fees_payments_mode" CHECK ("mode" IN ('cash', 'upi', 'card', 'cheque', 'bank_transfer', 'online'));
-- A convenience fee and a gateway belong to online payments only.
ALTER TABLE "fees_payments" ADD CONSTRAINT "fees_payments_online" CHECK (
    "fee_paise" >= 0 AND ("mode" = 'online') = ("gateway" IS NOT NULL) AND ("mode" = 'online' OR "fee_paise" = 0)
);
ALTER TABLE "fees_gateway_accounts" ADD CONSTRAINT "fees_gateway_accounts_provider" CHECK ("provider" IN ('razorpay', 'cashfree', 'phonepe'));
ALTER TABLE "fees_online_orders" ADD CONSTRAINT "fees_online_orders_status" CHECK ("status" IN ('created', 'paid', 'failed', 'mismatch'));
ALTER TABLE "fees_online_orders" ADD CONSTRAINT "fees_online_orders_amounts" CHECK (
    "dues_paise" > 0 AND "fee_paise" >= 0 AND "total_paise" = "dues_paise" + "fee_paise"
);
ALTER TABLE "fees_online_orders" ADD CONSTRAINT "fees_online_orders_paid" CHECK (("status" = 'paid') = ("payment_id" IS NOT NULL));
ALTER TABLE "fees_refunds" ADD CONSTRAINT "fees_refunds_status" CHECK ("status" IN ('requested', 'pending', 'processed', 'failed'));
ALTER TABLE "fees_refunds" ADD CONSTRAINT "fees_refunds_amount" CHECK ("amount_paise" > 0);

-- The fee and gateway of a payment are fixed like its amount.
CREATE OR REPLACE FUNCTION fees_payments_guard() RETURNS trigger AS $$
BEGIN
  IF NEW.amount_paise <> OLD.amount_paise OR NEW.student_id <> OLD.student_id
     OR NEW.academic_year_id <> OLD.academic_year_id OR NEW.mode <> OLD.mode
     OR NEW.fee_paise <> OLD.fee_paise OR NEW.gateway IS DISTINCT FROM OLD.gateway
     OR (OLD.receipt_no IS NOT NULL AND NEW.receipt_no IS DISTINCT FROM OLD.receipt_no) THEN
    RAISE EXCEPTION 'fees_payments: amount, fee, gateway, student, year, mode and receipt number are fixed' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Row-level security (ADR-020)
ALTER TABLE "fees_gateway_accounts" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "fees_gateway_accounts" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "fees_online_orders" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "fees_online_orders" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "fees_gateway_events" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "fees_gateway_events" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "fees_refunds" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "fees_refunds" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());

-- Orders, events and refunds are kept (request role).
REVOKE DELETE ON "fees_online_orders" FROM usms_app;
REVOKE DELETE ON "fees_gateway_events" FROM usms_app;
REVOKE DELETE ON "fees_refunds" FROM usms_app;
