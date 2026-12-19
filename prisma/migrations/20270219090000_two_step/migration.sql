-- Two-step sign-in for school staff (ADR-027): an authenticator app and one-time recovery codes.
ALTER TABLE "users"
  ADD COLUMN "totp_secret" TEXT,
  ADD COLUMN "totp_enabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "totp_last_step" INTEGER,
  ADD COLUMN "two_step_due_at" TIMESTAMPTZ,
  ADD CONSTRAINT "users_totp_secret" CHECK (NOT "totp_enabled" OR "totp_secret" IS NOT NULL);

CREATE TABLE "recovery_codes" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "user_id" UUID NOT NULL,
    "code_hash" TEXT NOT NULL,
    "used_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "recovery_codes_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "recovery_codes_user_id_code_hash_key" ON "recovery_codes"("user_id", "code_hash");
CREATE INDEX "recovery_codes_school_id_idx" ON "recovery_codes"("school_id");
ALTER TABLE "recovery_codes" ADD CONSTRAINT "recovery_codes_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "recovery_codes" ADD CONSTRAINT "recovery_codes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "recovery_codes" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "recovery_codes" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
