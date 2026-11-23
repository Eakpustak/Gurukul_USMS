-- core.auth: per-school parent sign-in methods; codes remember their channel (docs/modules/core-auth.md).

-- AlterTable
ALTER TABLE "otp_challenges" ADD COLUMN     "channel" TEXT NOT NULL DEFAULT 'sms';

-- CreateTable
CREATE TABLE "auth_settings" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "parent_methods" TEXT[] DEFAULT ARRAY['phone_otp']::TEXT[],
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "auth_settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "auth_settings_school_id_key" ON "auth_settings"("school_id");

-- AddForeignKey
ALTER TABLE "auth_settings" ADD CONSTRAINT "auth_settings_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "otp_challenges" ADD CONSTRAINT "otp_challenges_channel" CHECK ("channel" IN ('sms', 'email'));
ALTER TABLE "auth_settings" ADD CONSTRAINT "auth_settings_parent_methods" CHECK (
  cardinality("parent_methods") >= 1
  AND "parent_methods" <@ ARRAY['phone_otp', 'email_otp', 'email_password']::TEXT[]
);

-- School isolation (ADR-020).
ALTER TABLE "auth_settings" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "auth_settings" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
