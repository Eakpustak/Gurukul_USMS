-- Fees module slice 18: Cashfree and PhonePe PG adapters (docs/modules/fees.md §13 rule 6).

ALTER TABLE "fees_gateway_accounts" ADD COLUMN "sandbox" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "client_version" INTEGER;

ALTER TABLE "fees_gateway_accounts" ADD CONSTRAINT "fees_gateway_accounts_client_version" CHECK ("client_version" IS NULL OR "client_version" BETWEEN 1 AND 999);

ALTER TABLE "fees_online_orders" ADD COLUMN "checkout_token" TEXT;
ALTER TABLE "fees_online_orders" ADD CONSTRAINT "fees_online_orders_checkout_token_len" CHECK ("checkout_token" IS NULL OR char_length("checkout_token") <= 2048);
