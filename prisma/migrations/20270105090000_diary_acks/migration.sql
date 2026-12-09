-- diary slice 2: parents confirm "Seen" on pages the class teacher asks for (docs/modules/diary.md §13 (9)–(13)).
ALTER TABLE "dia_pages" ADD COLUMN "ack_requested" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "version" INTEGER NOT NULL DEFAULT 0;

-- Pages published before versions existed count as version 1.
UPDATE "dia_pages" SET "version" = 1 WHERE "status" = 'published';

CREATE TABLE "dia_acks" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "page_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'app',
    "seen_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dia_acks_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "dia_acks_page_id_idx" ON "dia_acks"("page_id");

CREATE UNIQUE INDEX "dia_acks_page_id_student_id_user_id_key" ON "dia_acks"("page_id", "student_id", "user_id");

ALTER TABLE "dia_acks" ADD CONSTRAINT "dia_acks_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "dia_acks" ADD CONSTRAINT "dia_acks_page_id_fkey" FOREIGN KEY ("page_id") REFERENCES "dia_pages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "dia_acks" ADD CONSTRAINT "dia_acks_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "dia_pages" ADD CONSTRAINT "dia_pages_version" CHECK ("version" >= 0 AND ("status" = 'draft') = ("version" = 0));
ALTER TABLE "dia_acks" ADD CONSTRAINT "dia_acks_version" CHECK ("version" >= 1);
ALTER TABLE "dia_acks" ADD CONSTRAINT "dia_acks_channel" CHECK ("channel" IN ('app'));

ALTER TABLE "dia_acks" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "dia_acks" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
