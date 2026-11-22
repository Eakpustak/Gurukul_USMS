
-- AlterTable
ALTER TABLE "roles" ADD COLUMN     "defaults_applied_at" TIMESTAMPTZ;


-- Existing system roles: everything up to now counts as decided (admins may have edited it).
UPDATE "roles" SET "defaults_applied_at" = now() WHERE "is_system";
