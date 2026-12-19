-- One logo per school for every document (core-settings.md). It lived in the exam settings, for
-- report cards and hall tickets only: logos already uploaded move over.
ALTER TABLE "school_profile" ADD COLUMN "logo_file_id" UUID;

UPDATE "school_profile" p
SET "logo_file_id" = e."logo_file_id"
FROM "exam_settings" e
WHERE e."school_id" = p."school_id" AND e."logo_file_id" IS NOT NULL;

ALTER TABLE "exam_settings" DROP COLUMN "logo_file_id";
