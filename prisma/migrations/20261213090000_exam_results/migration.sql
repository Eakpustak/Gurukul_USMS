-- Exams module slice 5: results made of weighted exams (docs/modules/exams.md §5, rules §13 (7)).

-- CreateTable
CREATE TABLE "exam_results" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "academic_year_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "exam_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exam_result_parts" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "result_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "weight" INTEGER NOT NULL,
    "best_of" INTEGER,

    CONSTRAINT "exam_result_parts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exam_result_exams" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "result_id" UUID NOT NULL,
    "part_id" UUID NOT NULL,
    "exam_id" UUID NOT NULL,

    CONSTRAINT "exam_result_exams_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "exam_results_school_id_academic_year_id_idx" ON "exam_results"("school_id", "academic_year_id");

-- CreateIndex
CREATE UNIQUE INDEX "exam_result_parts_result_id_position_key" ON "exam_result_parts"("result_id", "position");

-- CreateIndex
CREATE INDEX "exam_result_exams_part_id_idx" ON "exam_result_exams"("part_id");

-- CreateIndex
CREATE INDEX "exam_result_exams_exam_id_idx" ON "exam_result_exams"("exam_id");

-- CreateIndex
CREATE UNIQUE INDEX "exam_result_exams_result_id_exam_id_key" ON "exam_result_exams"("result_id", "exam_id");

-- AddForeignKey
ALTER TABLE "exam_results" ADD CONSTRAINT "exam_results_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_results" ADD CONSTRAINT "exam_results_academic_year_id_fkey" FOREIGN KEY ("academic_year_id") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_result_parts" ADD CONSTRAINT "exam_result_parts_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_result_parts" ADD CONSTRAINT "exam_result_parts_result_id_fkey" FOREIGN KEY ("result_id") REFERENCES "exam_results"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_result_exams" ADD CONSTRAINT "exam_result_exams_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_result_exams" ADD CONSTRAINT "exam_result_exams_result_id_fkey" FOREIGN KEY ("result_id") REFERENCES "exam_results"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_result_exams" ADD CONSTRAINT "exam_result_exams_part_id_fkey" FOREIGN KEY ("part_id") REFERENCES "exam_result_parts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_result_exams" ADD CONSTRAINT "exam_result_exams_exam_id_fkey" FOREIGN KEY ("exam_id") REFERENCES "exam_exams"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE UNIQUE INDEX "exam_results_name_key" ON "exam_results"("school_id", "academic_year_id", lower("name"));
ALTER TABLE "exam_results" ADD CONSTRAINT "exam_results_name_len" CHECK (char_length("name") BETWEEN 2 AND 60);
ALTER TABLE "exam_result_parts" ADD CONSTRAINT "exam_result_parts_weight" CHECK ("weight" BETWEEN 1 AND 100);
ALTER TABLE "exam_result_parts" ADD CONSTRAINT "exam_result_parts_best_of" CHECK ("best_of" IS NULL OR "best_of" >= 1);
ALTER TABLE "exam_result_parts" ADD CONSTRAINT "exam_result_parts_position" CHECK ("position" BETWEEN 0 AND 9);

ALTER TABLE "exam_results" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "exam_results" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "exam_result_parts" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "exam_result_parts" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "exam_result_exams" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "exam_result_exams" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
