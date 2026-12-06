-- Platform console (ADR-025): operators, their sessions and their audit log. Platform tables:
-- no school_id and no RLS, and request code (role usms_app) can't read or write them at all.

CREATE TABLE "platform_operators" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "must_change_password" BOOLEAN NOT NULL DEFAULT true,
    "totp_secret" TEXT,
    "totp_enabled" BOOLEAN NOT NULL DEFAULT false,
    "totp_last_step" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'active',
    "failed_logins" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ,
    "last_login_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "platform_operators_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "platform_operators_email_key" ON "platform_operators"("email");
ALTER TABLE "platform_operators" ADD CONSTRAINT "platform_operators_status" CHECK ("status" IN ('active', 'disabled'));
ALTER TABLE "platform_operators" ADD CONSTRAINT "platform_operators_email_lower" CHECK ("email" = lower("email"));
ALTER TABLE "platform_operators" ADD CONSTRAINT "platform_operators_totp" CHECK (NOT "totp_enabled" OR "totp_secret" IS NOT NULL);

CREATE TABLE "platform_sessions" (
    "id" UUID NOT NULL,
    "operator_id" UUID NOT NULL,
    "ip" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "revoked_at" TIMESTAMPTZ,

    CONSTRAINT "platform_sessions_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "platform_sessions_operator_id_idx" ON "platform_sessions"("operator_id");
ALTER TABLE "platform_sessions" ADD CONSTRAINT "platform_sessions_operator_id_fkey" FOREIGN KEY ("operator_id") REFERENCES "platform_operators"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "platform_audit_log" (
    "id" UUID NOT NULL,
    "operator_id" UUID,
    "action" TEXT NOT NULL,
    "school_id" UUID,
    "detail" JSONB,
    "ip" TEXT,
    "at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_audit_log_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "platform_audit_log_at_idx" ON "platform_audit_log"("at");

-- Request code runs as usms_app inside a school: it never sees operators or their trail.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'usms_app') THEN
    REVOKE ALL ON "platform_operators", "platform_sessions", "platform_audit_log" FROM usms_app;
  END IF;
END $$;
