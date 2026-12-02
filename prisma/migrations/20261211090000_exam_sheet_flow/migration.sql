-- Exams module slice 3: mark sheet approval flow (docs/modules/exams.md §5, rules §13).

CREATE TABLE "exam_sheets" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "paper_id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "submitted_by" UUID,
    "submitted_at" TIMESTAMPTZ,
    "checked_by" UUID,
    "checked_at" TIMESTAMPTZ,
    "locked_by" UUID,
    "locked_at" TIMESTAMPTZ,
    "note" TEXT,
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "exam_sheets_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "exam_sheets_section_id_idx" ON "exam_sheets"("section_id");

CREATE UNIQUE INDEX "exam_sheets_paper_id_section_id_key" ON "exam_sheets"("paper_id", "section_id");

ALTER TABLE "exam_sheets" ADD CONSTRAINT "exam_sheets_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "exam_sheets" ADD CONSTRAINT "exam_sheets_paper_id_fkey" FOREIGN KEY ("paper_id") REFERENCES "exam_papers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "exam_sheets" ADD CONSTRAINT "exam_sheets_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "sections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "exam_sheets" ADD CONSTRAINT "exam_sheets_status" CHECK ("status" IN ('draft', 'submitted', 'checked', 'locked'));
ALTER TABLE "exam_sheets" ADD CONSTRAINT "exam_sheets_note_len" CHECK ("note" IS NULL OR char_length("note") <= 300);

ALTER TABLE "exam_sheets" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "exam_sheets" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
