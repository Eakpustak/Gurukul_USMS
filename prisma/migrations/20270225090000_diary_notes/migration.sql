-- Diary notes about one child, for that child's parents only (diary.md §13 (14)-(17)).
CREATE TABLE "dia_notes" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "academic_year_id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "subject_id" UUID,
    "text" TEXT NOT NULL,
    "removed_at" TIMESTAMPTZ,
    "removed_by" UUID,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dia_notes_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "dia_notes_section_id_date_idx" ON "dia_notes"("section_id", "date");
CREATE INDEX "dia_notes_student_id_date_idx" ON "dia_notes"("student_id", "date");
CREATE INDEX "dia_notes_school_id_idx" ON "dia_notes"("school_id");
ALTER TABLE "dia_notes" ADD CONSTRAINT "dia_notes_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "dia_notes" ADD CONSTRAINT "dia_notes_academic_year_id_fkey" FOREIGN KEY ("academic_year_id") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "dia_notes" ADD CONSTRAINT "dia_notes_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "sections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "dia_notes" ADD CONSTRAINT "dia_notes_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "dia_notes" ADD CONSTRAINT "dia_notes_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Tenancy (ADR-020)
ALTER TABLE "dia_notes" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "dia_notes" USING ("school_id" = app_school_id())
  WITH CHECK ("school_id" = app_school_id());
