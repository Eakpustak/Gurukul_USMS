-- CreateEnum
CREATE TYPE "MessageChannel" AS ENUM ('sms', 'email');

-- CreateEnum
CREATE TYPE "MessageStatus" AS ENUM ('sending', 'done');

-- CreateEnum
CREATE TYPE "DeliveryStatus" AS ENUM ('queued', 'sending', 'sent', 'failed');

-- CreateTable
CREATE TABLE "comm_sms_templates" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "name" TEXT NOT NULL,
    "dlt_template_id" TEXT NOT NULL,
    "sender_id" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "comm_sms_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "comm_messages" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "channel" "MessageChannel" NOT NULL,
    "notice_id" UUID,
    "template_id" UUID,
    "slots" JSONB NOT NULL DEFAULT '[]',
    "subject" TEXT,
    "body" TEXT NOT NULL,
    "audience" "NoticeAudience" NOT NULL,
    "audience_sections" UUID[] DEFAULT ARRAY[]::UUID[],
    "recipients" TEXT NOT NULL,
    "account" TEXT NOT NULL,
    "total" INTEGER NOT NULL,
    "status" "MessageStatus" NOT NULL DEFAULT 'sending',
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ,

    CONSTRAINT "comm_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "comm_message_deliveries" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "message_id" UUID NOT NULL,
    "guardian_id" UUID,
    "to" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "about" TEXT NOT NULL,
    "text" TEXT,
    "status" "DeliveryStatus" NOT NULL DEFAULT 'queued',
    "error" TEXT,
    "attempts" SMALLINT NOT NULL DEFAULT 0,
    "sent_at" TIMESTAMPTZ,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "comm_message_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "comm_sms_templates_school_id_dlt_template_id_key" ON "comm_sms_templates"("school_id", "dlt_template_id");

-- CreateIndex
CREATE INDEX "comm_messages_school_id_created_at_idx" ON "comm_messages"("school_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "comm_messages_notice_id_idx" ON "comm_messages"("notice_id");

-- CreateIndex
CREATE INDEX "comm_message_deliveries_message_id_status_idx" ON "comm_message_deliveries"("message_id", "status");

-- CreateIndex
CREATE INDEX "comm_message_deliveries_school_id_status_idx" ON "comm_message_deliveries"("school_id", "status");

-- AddForeignKey
ALTER TABLE "comm_sms_templates" ADD CONSTRAINT "comm_sms_templates_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comm_messages" ADD CONSTRAINT "comm_messages_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comm_messages" ADD CONSTRAINT "comm_messages_notice_id_fkey" FOREIGN KEY ("notice_id") REFERENCES "comm_notices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comm_messages" ADD CONSTRAINT "comm_messages_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "comm_sms_templates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comm_message_deliveries" ADD CONSTRAINT "comm_message_deliveries_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comm_message_deliveries" ADD CONSTRAINT "comm_message_deliveries_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "comm_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Checks (communication.md §13 (12)–(18))
ALTER TABLE "comm_sms_templates" ADD CONSTRAINT "comm_sms_templates_name_check" CHECK (char_length("name") BETWEEN 1 AND 60);
ALTER TABLE "comm_sms_templates" ADD CONSTRAINT "comm_sms_templates_dlt_check" CHECK ("dlt_template_id" ~ '^[0-9]{10,30}$');
ALTER TABLE "comm_sms_templates" ADD CONSTRAINT "comm_sms_templates_sender_check" CHECK ("sender_id" ~ '^[A-Z0-9]{6}$');
ALTER TABLE "comm_sms_templates" ADD CONSTRAINT "comm_sms_templates_body_check" CHECK (char_length("body") BETWEEN 1 AND 1000);
ALTER TABLE "comm_messages" ADD CONSTRAINT "comm_messages_audience_check" CHECK ("audience" IN ('parents', 'sections'));
ALTER TABLE "comm_messages" ADD CONSTRAINT "comm_messages_sections_check" CHECK ("audience" <> 'sections' OR cardinality("audience_sections") > 0);
ALTER TABLE "comm_messages" ADD CONSTRAINT "comm_messages_recipients_check" CHECK ("recipients" IN ('primary', 'all'));
ALTER TABLE "comm_messages" ADD CONSTRAINT "comm_messages_account_check" CHECK ("account" IN ('school', 'env'));
ALTER TABLE "comm_messages" ADD CONSTRAINT "comm_messages_channel_check" CHECK (("channel" = 'sms' AND "template_id" IS NOT NULL) OR ("channel" = 'email' AND "subject" IS NOT NULL));
ALTER TABLE "comm_messages" ADD CONSTRAINT "comm_messages_total_check" CHECK ("total" > 0);
ALTER TABLE "comm_message_deliveries" ADD CONSTRAINT "comm_message_deliveries_error_check" CHECK ("error" IS NULL OR char_length("error") <= 200);

-- Tenancy (ADR-020)
ALTER TABLE "comm_sms_templates" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "comm_sms_templates" USING ("school_id" = app_school_id())
  WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "comm_messages" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "comm_messages" USING ("school_id" = app_school_id())
  WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "comm_message_deliveries" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "comm_message_deliveries" USING ("school_id" = app_school_id())
  WITH CHECK ("school_id" = app_school_id());
