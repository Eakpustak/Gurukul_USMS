-- Exams module slice 6: results published per class (docs/modules/exams.md §5, rules §13 (8)).

-- CreateTable
CREATE TABLE "exam_result_classes" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "result_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "status" TEXT NOT NULL,
    "published_by" UUID,
    "published_at" TIMESTAMPTZ,
    "unpublished_by" UUID,
    "unpublished_at" TIMESTAMPTZ,
    "note" TEXT,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "exam_result_classes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "exam_result_classes_class_id_idx" ON "exam_result_classes"("class_id");

-- CreateIndex
CREATE UNIQUE INDEX "exam_result_classes_result_id_class_id_key" ON "exam_result_classes"("result_id", "class_id");

-- AddForeignKey
ALTER TABLE "exam_result_classes" ADD CONSTRAINT "exam_result_classes_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_result_classes" ADD CONSTRAINT "exam_result_classes_result_id_fkey" FOREIGN KEY ("result_id") REFERENCES "exam_results"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_result_classes" ADD CONSTRAINT "exam_result_classes_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "exam_result_classes" ADD CONSTRAINT "exam_result_classes_status" CHECK ("status" IN ('published', 'unpublished'));
ALTER TABLE "exam_result_classes" ADD CONSTRAINT "exam_result_classes_note_len" CHECK ("note" IS NULL OR char_length("note") BETWEEN 3 AND 300);

ALTER TABLE "exam_result_classes" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "exam_result_classes" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
