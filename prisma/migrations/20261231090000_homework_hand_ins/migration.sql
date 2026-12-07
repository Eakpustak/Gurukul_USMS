-- homework slice 2: parents hand in text and photos / PDFs (docs/modules/homework.md §13 (2)–(3)).
CREATE TABLE "hw_hand_ins" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "homework_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "text" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "handed_in_at" TIMESTAMPTZ,
    "handed_in_by" UUID,
    "late" BOOLEAN NOT NULL DEFAULT false,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "hw_hand_ins_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "hw_hand_in_files" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "hand_in_id" UUID NOT NULL,
    "file_id" UUID NOT NULL,
    "file_name" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "hw_hand_in_files_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "hw_hand_ins_student_id_idx" ON "hw_hand_ins"("student_id");

CREATE UNIQUE INDEX "hw_hand_ins_homework_id_student_id_key" ON "hw_hand_ins"("homework_id", "student_id");

CREATE UNIQUE INDEX "hw_hand_in_files_file_id_key" ON "hw_hand_in_files"("file_id");

CREATE INDEX "hw_hand_in_files_hand_in_id_idx" ON "hw_hand_in_files"("hand_in_id");

ALTER TABLE "hw_hand_ins" ADD CONSTRAINT "hw_hand_ins_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "hw_hand_ins" ADD CONSTRAINT "hw_hand_ins_homework_id_fkey" FOREIGN KEY ("homework_id") REFERENCES "hw_assignments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "hw_hand_ins" ADD CONSTRAINT "hw_hand_ins_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "hw_hand_in_files" ADD CONSTRAINT "hw_hand_in_files_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "hw_hand_in_files" ADD CONSTRAINT "hw_hand_in_files_hand_in_id_fkey" FOREIGN KEY ("hand_in_id") REFERENCES "hw_hand_ins"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "hw_hand_ins" ADD CONSTRAINT "hw_hand_ins_status" CHECK ("status" IN ('draft', 'handed_in'));
ALTER TABLE "hw_hand_ins" ADD CONSTRAINT "hw_hand_ins_handed_in" CHECK (("status" = 'handed_in') = ("handed_in_at" IS NOT NULL));
ALTER TABLE "hw_hand_ins" ADD CONSTRAINT "hw_hand_ins_text_len" CHECK ("text" IS NULL OR char_length("text") <= 4000);
ALTER TABLE "hw_hand_in_files" ADD CONSTRAINT "hw_hand_in_files_size" CHECK ("size" > 0 AND "size" <= 10485760);
ALTER TABLE "hw_hand_in_files" ADD CONSTRAINT "hw_hand_in_files_mime" CHECK ("mime" IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp'));

ALTER TABLE "hw_hand_ins" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "hw_hand_ins" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "hw_hand_in_files" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "hw_hand_in_files" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
