-- Exams module slice 10: paper parts (docs/modules/exams.md §5, rules §13 (1), (25)–(28)).

-- AlterTable
ALTER TABLE "exam_papers" ADD COLUMN "parts" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "exam_papers" ADD CONSTRAINT "exam_papers_parts" CHECK (jsonb_typeof("parts") = 'array' AND jsonb_array_length("parts") IN (0, 2, 3, 4));

-- CreateTable
CREATE TABLE "exam_part_marks" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "paper_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "part" SMALLINT NOT NULL,
    "marks" DECIMAL(5,1),
    "code" TEXT,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "exam_part_marks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "exam_part_marks_student_id_idx" ON "exam_part_marks"("student_id");

-- CreateIndex
CREATE INDEX "exam_part_marks_section_id_idx" ON "exam_part_marks"("section_id");

-- CreateIndex
CREATE UNIQUE INDEX "exam_part_marks_paper_id_student_id_part_key" ON "exam_part_marks"("paper_id", "student_id", "part");

-- AddForeignKey
ALTER TABLE "exam_part_marks" ADD CONSTRAINT "exam_part_marks_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_part_marks" ADD CONSTRAINT "exam_part_marks_paper_id_fkey" FOREIGN KEY ("paper_id") REFERENCES "exam_papers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_part_marks" ADD CONSTRAINT "exam_part_marks_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_part_marks" ADD CONSTRAINT "exam_part_marks_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "sections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "exam_part_marks" ADD CONSTRAINT "exam_part_marks_part" CHECK ("part" BETWEEN 0 AND 3);
ALTER TABLE "exam_part_marks" ADD CONSTRAINT "exam_part_marks_marks" CHECK ("marks" IS NULL OR ("marks" BETWEEN 0 AND 1000 AND "marks" * 2 = trunc("marks" * 2)));
ALTER TABLE "exam_part_marks" ADD CONSTRAINT "exam_part_marks_code" CHECK ("code" IS NULL OR "code" IN ('AB', 'ML', 'EX'));
ALTER TABLE "exam_part_marks" ADD CONSTRAINT "exam_part_marks_one_of" CHECK (("marks" IS NULL) <> ("code" IS NULL));

ALTER TABLE "exam_part_marks" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "exam_part_marks" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
