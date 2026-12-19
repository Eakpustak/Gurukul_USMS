-- Android app (ADR-030): which kind of client a session belongs to, so a web cookie and an app
-- token can never be swapped.
ALTER TABLE "sessions"
  ADD COLUMN "client" TEXT NOT NULL DEFAULT 'web',
  ADD CONSTRAINT "sessions_client" CHECK ("client" IN ('web', 'android'));

-- Newest and oldest supported version of the app, set in the platform console.
CREATE TABLE "platform_app_versions" (
    "platform" TEXT NOT NULL,
    "latest" TEXT NOT NULL,
    "minimum" TEXT NOT NULL,
    "store_url" TEXT NOT NULL,
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "platform_app_versions_pkey" PRIMARY KEY ("platform"),
    CONSTRAINT "platform_app_versions_platform" CHECK ("platform" IN ('android'))
);

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'usms_app') THEN
    REVOKE ALL ON "platform_app_versions" FROM usms_app;
  END IF;
END $$;
