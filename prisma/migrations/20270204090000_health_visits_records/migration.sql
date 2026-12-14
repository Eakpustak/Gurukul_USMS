-- Health slices 3–5 (health.md §5, §13 (3), (4), (9)–(13)): sick-room visits, erasure 3 years
-- after a child leaves, vaccinations and yearly check-ups. Health content is always sealed.

-- Slice 4: suggestions can be erased in place.
ALTER TABLE "hlt_suggestions" ADD COLUMN "erased_at" TIMESTAMPTZ;
ALTER TABLE "hlt_suggestions" ALTER COLUMN "sealed" DROP NOT NULL;
ALTER TABLE "hlt_suggestions" ADD CONSTRAINT "hlt_suggestions_erased" CHECK (("sealed" IS NULL) = ("erased_at" IS NOT NULL));
ALTER TABLE "hlt_suggestions" ADD CONSTRAINT "hlt_suggestions_erased_decided" CHECK ("erased_at" IS NULL OR "status" <> 'pending');

-- Slice 3: sick-room visits.
CREATE TABLE "hlt_visits" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "student_id" UUID NOT NULL,
    "visit_date" DATE NOT NULL,
    "seen_at" TIMESTAMPTZ NOT NULL,
    "sealed" TEXT,
    "outcome" TEXT NOT NULL,
    "parents_told" INTEGER NOT NULL DEFAULT 0,
    "recorded_by" UUID,
    "erased_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "hlt_visits_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "hlt_visits_outcome" CHECK ("outcome" IN ('class', 'rested', 'home', 'hospital')),
    CONSTRAINT "hlt_visits_told" CHECK ("parents_told" >= 0),
    CONSTRAINT "hlt_visits_sealed" CHECK ("sealed" IS NULL OR "sealed" LIKE 'v1.%'),
    CONSTRAINT "hlt_visits_erased" CHECK (("sealed" IS NULL) = ("erased_at" IS NOT NULL))
);
CREATE INDEX "hlt_visits_school_id_visit_date_idx" ON "hlt_visits"("school_id", "visit_date");
CREATE INDEX "hlt_visits_school_id_student_id_seen_at_idx" ON "hlt_visits"("school_id", "student_id", "seen_at");
ALTER TABLE "hlt_visits" ADD CONSTRAINT "hlt_visits_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
REVOKE DELETE ON "hlt_visits" FROM usms_app;
ALTER TABLE "hlt_visits" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "hlt_visits" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());

-- Slice 5: vaccinations and yearly check-ups.
CREATE TABLE "hlt_records" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "student_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "on_date" DATE NOT NULL,
    "sealed" TEXT,
    "recorded_by" UUID,
    "removed_at" TIMESTAMPTZ,
    "removed_by" UUID,
    "remove_reason" TEXT,
    "erased_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "hlt_records_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "hlt_records_kind" CHECK ("kind" IN ('vaccination', 'checkup')),
    CONSTRAINT "hlt_records_sealed" CHECK ("sealed" IS NULL OR "sealed" LIKE 'v1.%'),
    CONSTRAINT "hlt_records_erased" CHECK (("sealed" IS NULL) = ("erased_at" IS NOT NULL)),
    CONSTRAINT "hlt_records_removed" CHECK (
      ("removed_at" IS NULL) = ("remove_reason" IS NULL)
      AND ("remove_reason" IS NULL OR char_length("remove_reason") BETWEEN 3 AND 200)
    )
);
CREATE INDEX "hlt_records_school_id_student_id_kind_on_date_idx" ON "hlt_records"("school_id", "student_id", "kind", "on_date");
ALTER TABLE "hlt_records" ADD CONSTRAINT "hlt_records_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
REVOKE DELETE ON "hlt_records" FROM usms_app;
ALTER TABLE "hlt_records" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "hlt_records" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
