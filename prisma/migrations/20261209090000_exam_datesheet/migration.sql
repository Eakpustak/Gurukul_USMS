-- Exams module slice 1: exams per academic year and class date sheets (docs/modules/exams.md §5).

CREATE TABLE "exam_exams" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "academic_year_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "starts_on" DATE NOT NULL,
    "ends_on" DATE NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "exam_exams_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "exam_papers" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "exam_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "start_time" TEXT,
    "duration_min" INTEGER,
    "max_marks" INTEGER NOT NULL,
    "pass_marks" INTEGER,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "exam_papers_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "exam_exams_school_id_academic_year_id_starts_on_idx" ON "exam_exams"("school_id", "academic_year_id", "starts_on");

CREATE INDEX "exam_papers_class_id_date_idx" ON "exam_papers"("class_id", "date");

CREATE INDEX "exam_papers_subject_id_idx" ON "exam_papers"("subject_id");

CREATE UNIQUE INDEX "exam_papers_exam_id_class_id_subject_id_key" ON "exam_papers"("exam_id", "class_id", "subject_id");

ALTER TABLE "exam_exams" ADD CONSTRAINT "exam_exams_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "exam_exams" ADD CONSTRAINT "exam_exams_academic_year_id_fkey" FOREIGN KEY ("academic_year_id") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "exam_papers" ADD CONSTRAINT "exam_papers_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "exam_papers" ADD CONSTRAINT "exam_papers_exam_id_fkey" FOREIGN KEY ("exam_id") REFERENCES "exam_exams"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "exam_papers" ADD CONSTRAINT "exam_papers_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "exam_papers" ADD CONSTRAINT "exam_papers_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE UNIQUE INDEX "exam_exams_year_name_key" ON "exam_exams"("school_id", "academic_year_id", lower("name"));

ALTER TABLE "exam_exams" ADD CONSTRAINT "exam_exams_kind" CHECK ("kind" IN ('unit_test', 'term', 'final', 'other'));
ALTER TABLE "exam_exams" ADD CONSTRAINT "exam_exams_name_len" CHECK (char_length("name") BETWEEN 2 AND 60);
ALTER TABLE "exam_exams" ADD CONSTRAINT "exam_exams_days" CHECK ("ends_on" >= "starts_on" AND "ends_on" - "starts_on" < 62);
ALTER TABLE "exam_papers" ADD CONSTRAINT "exam_papers_start_time" CHECK ("start_time" IS NULL OR "start_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
ALTER TABLE "exam_papers" ADD CONSTRAINT "exam_papers_duration" CHECK ("duration_min" IS NULL OR "duration_min" BETWEEN 15 AND 480);
ALTER TABLE "exam_papers" ADD CONSTRAINT "exam_papers_max_marks" CHECK ("max_marks" BETWEEN 1 AND 1000);
ALTER TABLE "exam_papers" ADD CONSTRAINT "exam_papers_pass_marks" CHECK ("pass_marks" IS NULL OR "pass_marks" BETWEEN 0 AND "max_marks");

ALTER TABLE "exam_exams" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "exam_exams" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "exam_papers" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "exam_papers" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
