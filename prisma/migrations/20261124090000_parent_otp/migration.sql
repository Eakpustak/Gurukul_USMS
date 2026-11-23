-- core.auth: parent phone sign-in codes (docs/modules/core-auth.md). Only the code's HMAC is stored.

-- CreateTable
CREATE TABLE "otp_challenges" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "user_id" UUID NOT NULL,
    "code_hash" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "consumed_at" TIMESTAMPTZ,
    "ip" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "otp_challenges_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "otp_challenges_user_id_created_at_idx" ON "otp_challenges"("user_id", "created_at" DESC);

-- AddForeignKey
ALTER TABLE "otp_challenges" ADD CONSTRAINT "otp_challenges_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "otp_challenges" ADD CONSTRAINT "otp_challenges_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "otp_challenges" ADD CONSTRAINT "otp_challenges_attempts" CHECK ("attempts" BETWEEN 0 AND 3);

-- School isolation (ADR-020).
ALTER TABLE "otp_challenges" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "otp_challenges" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
