-- The Android app pays in the phone's browser (ADR-031): a link that opens one order, once.
-- Only a hash of its secret is kept.
ALTER TABLE "fees_online_orders"
    ADD COLUMN "pay_link_hash" TEXT,
    ADD COLUMN "pay_link_until" TIMESTAMPTZ,
    ADD COLUMN "pay_link_opened_at" TIMESTAMPTZ,
    ADD CONSTRAINT "fees_online_orders_pay_link_check" CHECK (
        ("pay_link_hash" IS NULL) = ("pay_link_until" IS NULL)
        AND ("pay_link_opened_at" IS NULL OR "pay_link_hash" IS NOT NULL)
    );
CREATE UNIQUE INDEX "fees_online_orders_pay_link_hash_key" ON "fees_online_orders"("pay_link_hash");
