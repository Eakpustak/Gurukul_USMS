-- Delete school from the platform console: closed at once, erased after a 30-day grace.
ALTER TABLE "schools" ADD COLUMN "delete_after" TIMESTAMPTZ,
ADD COLUMN "delete_requested_by" UUID;
