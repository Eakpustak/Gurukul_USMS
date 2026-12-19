-- Browsers a person has signed in from, to tell them about a new one (SECURITY.md). Only a hash
-- of the browser's random cookie is kept.
CREATE TABLE "auth_devices" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "user_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "last_used_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "auth_devices_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "auth_devices_user_id_token_hash_key" ON "auth_devices"("user_id", "token_hash");
CREATE INDEX "auth_devices_school_id_idx" ON "auth_devices"("school_id");
ALTER TABLE "auth_devices" ADD CONSTRAINT "auth_devices_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "auth_devices" ADD CONSTRAINT "auth_devices_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "auth_devices" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "auth_devices" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
