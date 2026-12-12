-- Admissions slice 5: erase child and parent details of applications that never became students,
-- one year after their admission year ends (admissions.md §13 (19), (24)–(27)).
ALTER TABLE "adm_applications" ADD COLUMN "erased_at" TIMESTAMPTZ;
ALTER TABLE "adm_applications" ALTER COLUMN "first_name" DROP NOT NULL,
  ALTER COLUMN "guardian_name" DROP NOT NULL,
  ALTER COLUMN "guardian_relation" DROP NOT NULL,
  ALTER COLUMN "guardian_phone" DROP NOT NULL;
-- Until erased the required details are there; once erased none of them are, and it was never admitted.
ALTER TABLE "adm_applications" ADD CONSTRAINT "adm_applications_details" CHECK (
  "erased_at" IS NOT NULL OR (
    "first_name" IS NOT NULL AND "guardian_name" IS NOT NULL
    AND "guardian_relation" IS NOT NULL AND "guardian_phone" IS NOT NULL
  )
);
ALTER TABLE "adm_applications" ADD CONSTRAINT "adm_applications_erased" CHECK (
  "erased_at" IS NULL OR (
    "stage" <> 'admitted'
    AND "first_name" IS NULL AND "last_name" IS NULL AND "dob" IS NULL AND "gender" IS NULL
    AND "previous_school" IS NULL AND "guardian_name" IS NULL AND "guardian_relation" IS NULL
    AND "guardian_phone" IS NULL AND "guardian_email" IS NULL AND "note" IS NULL
    AND "stage_note" IS NULL
  )
);
