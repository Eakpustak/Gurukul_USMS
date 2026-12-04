-- Exams module slice 2: marks entry (docs/modules/exams.md §5) and the school exam settings.

CREATE TABLE "exam_marks" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "paper_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "marks" DECIMAL(5,1),
    "code" TEXT,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "exam_marks_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "exam_settings" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "half_marks" BOOLEAN NOT NULL DEFAULT false,
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "exam_settings_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "exam_marks_paper_id_section_id_idx" ON "exam_marks"("paper_id", "section_id");

CREATE INDEX "exam_marks_student_id_idx" ON "exam_marks"("student_id");

CREATE INDEX "exam_marks_section_id_idx" ON "exam_marks"("section_id");

CREATE UNIQUE INDEX "exam_marks_paper_id_student_id_key" ON "exam_marks"("paper_id", "student_id");

CREATE UNIQUE INDEX "exam_settings_school_id_key" ON "exam_settings"("school_id");

ALTER TABLE "exam_marks" ADD CONSTRAINT "exam_marks_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "exam_marks" ADD CONSTRAINT "exam_marks_paper_id_fkey" FOREIGN KEY ("paper_id") REFERENCES "exam_papers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "exam_marks" ADD CONSTRAINT "exam_marks_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "exam_marks" ADD CONSTRAINT "exam_marks_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "sections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "exam_settings" ADD CONSTRAINT "exam_settings_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "exam_marks" ADD CONSTRAINT "exam_marks_marks" CHECK ("marks" IS NULL OR ("marks" BETWEEN 0 AND 1000 AND "marks" * 2 = trunc("marks" * 2)));
ALTER TABLE "exam_marks" ADD CONSTRAINT "exam_marks_code" CHECK ("code" IS NULL OR "code" IN ('AB', 'ML', 'EX'));
ALTER TABLE "exam_marks" ADD CONSTRAINT "exam_marks_one_of" CHECK (("marks" IS NULL) <> ("code" IS NULL));

ALTER TABLE "exam_marks" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "exam_marks" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "exam_settings" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "exam_settings" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
