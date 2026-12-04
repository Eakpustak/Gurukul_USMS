-- Exams module slice 4: grade scales and the pass rule (docs/modules/exams.md §5, rules §13).

ALTER TABLE "exam_settings" ADD COLUMN     "compartment_max_papers" INTEGER NOT NULL DEFAULT 2,
ADD COLUMN     "overall_pass_percent" INTEGER NOT NULL DEFAULT 33;

CREATE TABLE "exam_grade_scales" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "name" TEXT NOT NULL,
    "bands" JSONB NOT NULL,
    "class_names" TEXT[],
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "exam_grade_scales_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "exam_grade_scales_school_id_idx" ON "exam_grade_scales"("school_id");

ALTER TABLE "exam_grade_scales" ADD CONSTRAINT "exam_grade_scales_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE UNIQUE INDEX "exam_grade_scales_name_key" ON "exam_grade_scales"("school_id", lower("name"));
CREATE UNIQUE INDEX "exam_grade_scales_default_key" ON "exam_grade_scales"("school_id") WHERE "is_default";
ALTER TABLE "exam_grade_scales" ADD CONSTRAINT "exam_grade_scales_name_len" CHECK (char_length("name") BETWEEN 2 AND 40);
ALTER TABLE "exam_settings" ADD CONSTRAINT "exam_settings_overall_pass" CHECK ("overall_pass_percent" BETWEEN 0 AND 100);
ALTER TABLE "exam_settings" ADD CONSTRAINT "exam_settings_compartment" CHECK ("compartment_max_papers" BETWEEN 0 AND 5);

ALTER TABLE "exam_grade_scales" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "exam_grade_scales" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
