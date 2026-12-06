-- Exams module slice 8: co-scholastic areas and grades (docs/modules/exams.md §5, rules §13 (18)–(20)).

-- CreateTable
CREATE TABLE "exam_cosch_areas" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "name" TEXT NOT NULL,
    "grades" JSONB NOT NULL,
    "class_names" TEXT[],
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "exam_cosch_areas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exam_cosch_grades" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "result_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "area_id" UUID NOT NULL,
    "grade" TEXT NOT NULL,
    "written_by" UUID,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "exam_cosch_grades_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "exam_cosch_grades_area_id_idx" ON "exam_cosch_grades"("area_id");

-- CreateIndex
CREATE INDEX "exam_cosch_grades_student_id_idx" ON "exam_cosch_grades"("student_id");

-- CreateIndex
CREATE UNIQUE INDEX "exam_cosch_grades_result_id_student_id_area_id_key" ON "exam_cosch_grades"("result_id", "student_id", "area_id");

-- One name per school, any case.
CREATE UNIQUE INDEX "exam_cosch_areas_school_name_key" ON "exam_cosch_areas"("school_id", lower("name"));

-- AddForeignKey
ALTER TABLE "exam_cosch_areas" ADD CONSTRAINT "exam_cosch_areas_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_cosch_grades" ADD CONSTRAINT "exam_cosch_grades_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_cosch_grades" ADD CONSTRAINT "exam_cosch_grades_result_id_fkey" FOREIGN KEY ("result_id") REFERENCES "exam_results"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_cosch_grades" ADD CONSTRAINT "exam_cosch_grades_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_cosch_grades" ADD CONSTRAINT "exam_cosch_grades_area_id_fkey" FOREIGN KEY ("area_id") REFERENCES "exam_cosch_areas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "exam_cosch_areas" ADD CONSTRAINT "exam_cosch_areas_name_len" CHECK (char_length("name") BETWEEN 2 AND 60);
ALTER TABLE "exam_cosch_areas" ADD CONSTRAINT "exam_cosch_areas_grades_array" CHECK (jsonb_typeof("grades") = 'array' AND jsonb_array_length("grades") BETWEEN 2 AND 10);
ALTER TABLE "exam_cosch_grades" ADD CONSTRAINT "exam_cosch_grades_grade_len" CHECK (char_length("grade") BETWEEN 1 AND 4);

ALTER TABLE "exam_cosch_areas" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "exam_cosch_areas" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "exam_cosch_grades" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "exam_cosch_grades" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
