-- diary slice 1: a page per section and school day with classwork / reminder / remark lines; revisions keep earlier wordings once published (docs/modules/diary.md).
CREATE TABLE "dia_pages" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "academic_year_id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "published_at" TIMESTAMPTZ,
    "published_by" UUID,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "dia_pages_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "dia_lines" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "page_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "subject_id" UUID,
    "text" TEXT NOT NULL,
    "edited" BOOLEAN NOT NULL DEFAULT false,
    "removed_at" TIMESTAMPTZ,
    "removed_by" UUID,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "dia_lines_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "dia_line_revisions" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "line_id" UUID NOT NULL,
    "text" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "changed_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dia_line_revisions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "dia_pages_section_id_date_idx" ON "dia_pages"("section_id", "date");

CREATE UNIQUE INDEX "dia_pages_school_id_section_id_date_key" ON "dia_pages"("school_id", "section_id", "date");

CREATE INDEX "dia_lines_page_id_idx" ON "dia_lines"("page_id");

CREATE INDEX "dia_line_revisions_line_id_idx" ON "dia_line_revisions"("line_id");

ALTER TABLE "dia_pages" ADD CONSTRAINT "dia_pages_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "dia_pages" ADD CONSTRAINT "dia_pages_academic_year_id_fkey" FOREIGN KEY ("academic_year_id") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "dia_pages" ADD CONSTRAINT "dia_pages_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "sections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "dia_lines" ADD CONSTRAINT "dia_lines_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "dia_lines" ADD CONSTRAINT "dia_lines_page_id_fkey" FOREIGN KEY ("page_id") REFERENCES "dia_pages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "dia_lines" ADD CONSTRAINT "dia_lines_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "dia_line_revisions" ADD CONSTRAINT "dia_line_revisions_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "dia_line_revisions" ADD CONSTRAINT "dia_line_revisions_line_id_fkey" FOREIGN KEY ("line_id") REFERENCES "dia_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "dia_pages" ADD CONSTRAINT "dia_pages_status" CHECK ("status" IN ('draft', 'published'));
ALTER TABLE "dia_pages" ADD CONSTRAINT "dia_pages_published" CHECK ("status" = 'draft' OR "published_at" IS NOT NULL);
ALTER TABLE "dia_lines" ADD CONSTRAINT "dia_lines_kind" CHECK ("kind" IN ('classwork', 'reminder', 'remark'));
ALTER TABLE "dia_lines" ADD CONSTRAINT "dia_lines_classwork_subject" CHECK ("kind" <> 'classwork' OR "subject_id" IS NOT NULL);
ALTER TABLE "dia_lines" ADD CONSTRAINT "dia_lines_text_len" CHECK (char_length("text") BETWEEN 2 AND 1000);
ALTER TABLE "dia_line_revisions" ADD CONSTRAINT "dia_line_revisions_action" CHECK ("action" IN ('edited', 'removed'));

ALTER TABLE "dia_pages" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "dia_pages" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "dia_lines" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "dia_lines" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "dia_line_revisions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "dia_line_revisions" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
