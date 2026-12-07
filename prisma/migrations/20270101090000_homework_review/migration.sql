-- homework slice 3: review with a mark and remark, send back to redo, close / reopen, teacher attachments (homework.md §13).
ALTER TABLE "hw_assignments" ADD COLUMN     "closed_at" TIMESTAMPTZ,
ADD COLUMN     "closed_by" UUID;

ALTER TABLE "hw_hand_ins" ADD COLUMN     "return_note" TEXT,
ADD COLUMN     "returned_at" TIMESTAMPTZ,
ADD COLUMN     "returned_by" UUID,
ADD COLUMN     "review_mark" TEXT,
ADD COLUMN     "review_remark" TEXT,
ADD COLUMN     "reviewed_at" TIMESTAMPTZ,
ADD COLUMN     "reviewed_by" UUID;

CREATE TABLE "hw_assignment_files" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "homework_id" UUID NOT NULL,
    "file_id" UUID NOT NULL,
    "file_name" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "hw_assignment_files_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "hw_assignment_files_file_id_key" ON "hw_assignment_files"("file_id");

CREATE INDEX "hw_assignment_files_homework_id_idx" ON "hw_assignment_files"("homework_id");

ALTER TABLE "hw_assignment_files" ADD CONSTRAINT "hw_assignment_files_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "hw_assignment_files" ADD CONSTRAINT "hw_assignment_files_homework_id_fkey" FOREIGN KEY ("homework_id") REFERENCES "hw_assignments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "hw_hand_ins" DROP CONSTRAINT "hw_hand_ins_status";
ALTER TABLE "hw_hand_ins" ADD CONSTRAINT "hw_hand_ins_status" CHECK ("status" IN ('draft', 'handed_in', 'reviewed'));
ALTER TABLE "hw_hand_ins" DROP CONSTRAINT "hw_hand_ins_handed_in";
ALTER TABLE "hw_hand_ins" ADD CONSTRAINT "hw_hand_ins_handed_in" CHECK (("status" IN ('handed_in', 'reviewed')) = ("handed_in_at" IS NOT NULL));
ALTER TABLE "hw_hand_ins" ADD CONSTRAINT "hw_hand_ins_reviewed" CHECK (("status" = 'reviewed') = ("review_mark" IS NOT NULL AND "reviewed_at" IS NOT NULL));
ALTER TABLE "hw_hand_ins" ADD CONSTRAINT "hw_hand_ins_review_mark" CHECK ("review_mark" IS NULL OR "review_mark" IN ('well_done', 'good', 'needs_work'));
ALTER TABLE "hw_hand_ins" ADD CONSTRAINT "hw_hand_ins_review_len" CHECK (("review_remark" IS NULL OR char_length("review_remark") <= 500) AND ("return_note" IS NULL OR char_length("return_note") <= 300));
ALTER TABLE "hw_assignment_files" ADD CONSTRAINT "hw_assignment_files_size" CHECK ("size" > 0 AND "size" <= 10485760);
ALTER TABLE "hw_assignment_files" ADD CONSTRAINT "hw_assignment_files_mime" CHECK ("mime" IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp'));

ALTER TABLE "hw_assignment_files" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "hw_assignment_files" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
