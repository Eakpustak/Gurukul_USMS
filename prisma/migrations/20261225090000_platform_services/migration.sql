-- Outside services set in the platform console: platform default (school_id NULL) or a school's own.
CREATE TABLE "platform_services" (
    "id" UUID NOT NULL,
    "school_id" UUID,
    "kind" TEXT NOT NULL,
    "settings" JSONB NOT NULL DEFAULT '{}',
    "secret" TEXT,
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "platform_services_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "platform_services" ADD CONSTRAINT "platform_services_kind" CHECK ("kind" IN ('email', 'sms', 'google'));
ALTER TABLE "platform_services" ADD CONSTRAINT "platform_services_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- One platform default and one override per school for each kind.
CREATE UNIQUE INDEX "platform_services_default_key" ON "platform_services"("kind") WHERE "school_id" IS NULL;
CREATE UNIQUE INDEX "platform_services_school_key" ON "platform_services"("school_id", "kind") WHERE "school_id" IS NOT NULL;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'usms_app') THEN
    REVOKE ALL ON "platform_services" FROM usms_app;
  END IF;
END $$;
