-- homework slice 1: homework set per section and subject (docs/modules/homework.md).
CREATE TABLE "hw_assignments" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "academic_year_id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "details" TEXT,
    "set_on" DATE NOT NULL,
    "due_on" DATE NOT NULL,
    "set_by" UUID,
    "updated_by" UUID,
    "status" TEXT NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "hw_assignments_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "hw_assignments_section_id_due_on_idx" ON "hw_assignments"("section_id", "due_on");

ALTER TABLE "hw_assignments" ADD CONSTRAINT "hw_assignments_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "hw_assignments" ADD CONSTRAINT "hw_assignments_academic_year_id_fkey" FOREIGN KEY ("academic_year_id") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "hw_assignments" ADD CONSTRAINT "hw_assignments_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "sections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "hw_assignments" ADD CONSTRAINT "hw_assignments_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "hw_assignments" ADD CONSTRAINT "hw_assignments_status" CHECK ("status" IN ('active', 'removed'));
ALTER TABLE "hw_assignments" ADD CONSTRAINT "hw_assignments_title_len" CHECK (char_length("title") BETWEEN 3 AND 120);
ALTER TABLE "hw_assignments" ADD CONSTRAINT "hw_assignments_details_len" CHECK ("details" IS NULL OR char_length("details") <= 4000);
ALTER TABLE "hw_assignments" ADD CONSTRAINT "hw_assignments_dates" CHECK ("due_on" >= "set_on");

ALTER TABLE "hw_assignments" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "hw_assignments" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
