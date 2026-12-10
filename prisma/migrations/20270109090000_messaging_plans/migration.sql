-- AlterTable
ALTER TABLE "comm_message_deliveries" ADD COLUMN     "parts" SMALLINT NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "platform_messaging_plans" (
    "school_id" UUID NOT NULL,
    "mode" TEXT NOT NULL,
    "sms_part_paise" INTEGER NOT NULL DEFAULT 0,
    "email_paise" INTEGER NOT NULL DEFAULT 0,
    "email_credits" INTEGER NOT NULL DEFAULT 0,
    "note" TEXT,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "platform_messaging_plans_pkey" PRIMARY KEY ("school_id")
);

-- CreateTable
CREATE TABLE "platform_messaging_credits" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "credits" INTEGER NOT NULL,
    "message_id" UUID,
    "price_paise" INTEGER,
    "reference" TEXT,
    "note" TEXT,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_messaging_credits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_messaging_usage" (
    "message_id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "channel" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "units" INTEGER NOT NULL,
    "unit_price" INTEGER NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "credits" INTEGER NOT NULL,
    "month" DATE NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "platform_messaging_usage_pkey" PRIMARY KEY ("message_id")
);

-- CreateIndex
CREATE INDEX "platform_messaging_credits_school_id_created_at_idx" ON "platform_messaging_credits"("school_id", "created_at");

-- CreateIndex
CREATE INDEX "platform_messaging_credits_message_id_idx" ON "platform_messaging_credits"("message_id");

-- CreateIndex
CREATE INDEX "platform_messaging_usage_school_id_month_idx" ON "platform_messaging_usage"("school_id", "month");

-- AddForeignKey
ALTER TABLE "platform_messaging_plans" ADD CONSTRAINT "platform_messaging_plans_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Checks (communication.md §13 (19)–(25))
ALTER TABLE "comm_messages" DROP CONSTRAINT "comm_messages_account_check";
ALTER TABLE "comm_messages" ADD CONSTRAINT "comm_messages_account_check" CHECK ("account" IN ('school', 'eakpustak', 'env'));
ALTER TABLE "comm_message_deliveries" ADD CONSTRAINT "comm_message_deliveries_parts_check" CHECK ("parts" BETWEEN 1 AND 20);
ALTER TABLE "platform_messaging_plans" ADD CONSTRAINT "platform_messaging_plans_mode_check" CHECK ("mode" IN ('billed', 'credits'));
ALTER TABLE "platform_messaging_plans" ADD CONSTRAINT "platform_messaging_plans_prices_check" CHECK ("sms_part_paise" >= 0 AND "email_paise" >= 0 AND "email_credits" >= 0);
ALTER TABLE "platform_messaging_credits" ADD CONSTRAINT "platform_messaging_credits_kind_check" CHECK ("kind" IN ('pack', 'adjust', 'hold', 'release'));
ALTER TABLE "platform_messaging_credits" ADD CONSTRAINT "platform_messaging_credits_sign_check" CHECK (
  ("kind" = 'pack' AND "credits" > 0) OR ("kind" = 'release' AND "credits" > 0)
  OR ("kind" = 'hold' AND "credits" < 0) OR ("kind" = 'adjust' AND "credits" <> 0 AND "note" IS NOT NULL));
ALTER TABLE "platform_messaging_credits" ADD CONSTRAINT "platform_messaging_credits_message_check" CHECK (("kind" IN ('hold', 'release')) = ("message_id" IS NOT NULL));
ALTER TABLE "platform_messaging_usage" ADD CONSTRAINT "platform_messaging_usage_check" CHECK ("channel" IN ('sms', 'email') AND "mode" IN ('billed', 'credits') AND "units" >= 0 AND "unit_price" >= 0 AND "amount_paise" >= 0 AND "credits" >= 0);

-- The credit ledger is append-only (a correction is a new 'adjust' row).
CREATE FUNCTION platform_messaging_credits_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'platform_messaging_credits is append-only';
END $$;
CREATE TRIGGER platform_messaging_credits_frozen
  BEFORE UPDATE OR DELETE ON "platform_messaging_credits"
  FOR EACH ROW EXECUTE FUNCTION platform_messaging_credits_frozen();

-- Platform tables: the request role has no access (ADR-025).
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'usms_app') THEN
    REVOKE ALL ON "platform_messaging_plans", "platform_messaging_credits", "platform_messaging_usage" FROM usms_app;
  END IF;
END $$;
