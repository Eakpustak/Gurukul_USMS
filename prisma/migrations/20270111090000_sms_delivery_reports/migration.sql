-- SMS delivery reports from the provider (communication slice 6).
ALTER TABLE "comm_message_deliveries" ADD COLUMN "report" TEXT;
ALTER TABLE "comm_message_deliveries" ADD COLUMN "reported_at" TIMESTAMPTZ;
ALTER TABLE "comm_message_deliveries" ADD CONSTRAINT "comm_message_deliveries_report_check" CHECK (
  ("report" IS NULL AND "reported_at" IS NULL)
  OR ("report" IN ('delivered', 'undelivered') AND "reported_at" IS NOT NULL));
