-- core.auth: per-school switch for Google sign-in (staff and parents) (docs/modules/core-auth.md).

-- AlterTable
ALTER TABLE "auth_settings" ADD COLUMN     "google_enabled" BOOLEAN NOT NULL DEFAULT false;
