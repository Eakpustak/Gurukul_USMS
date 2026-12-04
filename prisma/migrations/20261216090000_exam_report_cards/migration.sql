-- Exams module slice 7: report cards (docs/modules/exams.md §5, rules §13 (14)–(17)).

ALTER TABLE "exam_settings" ADD COLUMN "card_attendance" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "card_remarks" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "card_rank" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "card_signature" TEXT NOT NULL DEFAULT 'lines',
ADD COLUMN "logo_file_id" UUID,
ADD COLUMN "signature_file_id" UUID;

ALTER TABLE "exam_settings" ADD CONSTRAINT "exam_settings_card_signature" CHECK ("card_signature" IN ('lines', 'image'));

-- CreateTable
CREATE TABLE "exam_result_remarks" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "result_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "remark" TEXT NOT NULL,
    "written_by" UUID,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "exam_result_remarks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "exam_result_remarks_student_id_idx" ON "exam_result_remarks"("student_id");

-- CreateIndex
CREATE UNIQUE INDEX "exam_result_remarks_result_id_student_id_key" ON "exam_result_remarks"("result_id", "student_id");

-- AddForeignKey
ALTER TABLE "exam_result_remarks" ADD CONSTRAINT "exam_result_remarks_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_result_remarks" ADD CONSTRAINT "exam_result_remarks_result_id_fkey" FOREIGN KEY ("result_id") REFERENCES "exam_results"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_result_remarks" ADD CONSTRAINT "exam_result_remarks_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "exam_result_remarks" ADD CONSTRAINT "exam_result_remarks_len" CHECK (char_length("remark") BETWEEN 1 AND 300);

ALTER TABLE "exam_result_remarks" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "exam_result_remarks" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
