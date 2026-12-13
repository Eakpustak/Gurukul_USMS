-- Visitors slice 4: visitors' personal details erased a year after the visit (visitors.md §13 (4)).
ALTER TABLE "vis_visits" ADD COLUMN "erased_at" TIMESTAMPTZ;
ALTER TABLE "vis_visits" ALTER COLUMN "name" DROP NOT NULL,
  ALTER COLUMN "phone" DROP NOT NULL,
  ALTER COLUMN "to_meet" DROP NOT NULL;
-- Until erased the details are there; once erased none of them are.
ALTER TABLE "vis_visits" ADD CONSTRAINT "vis_visits_details" CHECK (
  "erased_at" IS NOT NULL OR ("name" IS NOT NULL AND "phone" IS NOT NULL AND "to_meet" IS NOT NULL)
);
ALTER TABLE "vis_visits" ADD CONSTRAINT "vis_visits_erased" CHECK (
  "erased_at" IS NULL OR (
    "name" IS NULL AND "phone" IS NULL AND "to_meet" IS NULL AND "purpose_note" IS NULL
    AND "id_type" IS NULL AND "id_last4" IS NULL AND "photo_file_id" IS NULL
  )
);
CREATE INDEX "vis_visits_school_id_erased_at_visit_date_idx" ON "vis_visits"("school_id", "erased_at", "visit_date");
