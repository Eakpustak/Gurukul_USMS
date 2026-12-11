-- Monthly messaging usage invoices (communication.md §13 (26)–(30)).

-- AlterTable
ALTER TABLE "platform_billing_settings" ADD COLUMN "messaging_sac" TEXT;

-- AlterTable: invoices are yearly (count date) or messaging (month billed). The append-only
-- trigger only fires on UPDATE / DELETE, so adding a column with a default is fine.
ALTER TABLE "platform_billing_invoices" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'yearly';
ALTER TABLE "platform_billing_invoices" ADD CONSTRAINT "platform_billing_invoices_kind_check" CHECK (
  "kind" = 'yearly' OR ("kind" = 'messaging' AND "students" = 0 AND EXTRACT(DAY FROM "count_date") = 1));
DROP INDEX "platform_billing_invoices_school_id_count_date_key";
CREATE UNIQUE INDEX "platform_billing_invoices_school_id_kind_count_date_key" ON "platform_billing_invoices"("school_id", "kind", "count_date");

-- AlterTable
ALTER TABLE "platform_messaging_usage" ADD COLUMN "invoiced_units" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "platform_messaging_usage" ADD CONSTRAINT "platform_messaging_usage_invoiced_check" CHECK ("invoiced_units" >= 0);
CREATE INDEX "platform_messaging_usage_mode_month_idx" ON "platform_messaging_usage"("mode", "month");
