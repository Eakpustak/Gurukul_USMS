-- CreateTable
CREATE TABLE "tt_covers" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "date" DATE NOT NULL,
    "lesson_id" UUID,
    "absent_id" UUID NOT NULL,
    "substitute_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "note" TEXT,
    "period_name" TEXT NOT NULL,
    "start_min" SMALLINT NOT NULL,
    "end_min" SMALLINT NOT NULL,
    "subject_name" TEXT NOT NULL,
    "group_name" TEXT,
    "sections" TEXT[],
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "tt_covers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "tt_covers_school_id_date_idx" ON "tt_covers"("school_id", "date");

-- CreateIndex
CREATE INDEX "tt_covers_substitute_id_date_idx" ON "tt_covers"("substitute_id", "date");

-- CreateIndex
CREATE INDEX "tt_covers_absent_id_date_idx" ON "tt_covers"("absent_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "tt_covers_lesson_id_date_key" ON "tt_covers"("lesson_id", "date");

-- AddForeignKey
ALTER TABLE "tt_covers" ADD CONSTRAINT "tt_covers_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tt_covers" ADD CONSTRAINT "tt_covers_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "tt_lessons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tt_covers" ADD CONSTRAINT "tt_covers_absent_id_fkey" FOREIGN KEY ("absent_id") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tt_covers" ADD CONSTRAINT "tt_covers_substitute_id_fkey" FOREIGN KEY ("substitute_id") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Checks (timetable.md §13 (8)–(11))
ALTER TABLE "tt_covers" ADD CONSTRAINT "tt_covers_reason_check" CHECK ("reason" IN ('leave', 'training', 'duty', 'other'));
ALTER TABLE "tt_covers" ADD CONSTRAINT "tt_covers_note_check" CHECK ("note" IS NULL OR char_length("note") <= 200);
ALTER TABLE "tt_covers" ADD CONSTRAINT "tt_covers_people_check" CHECK ("absent_id" <> "substitute_id");
ALTER TABLE "tt_covers" ADD CONSTRAINT "tt_covers_time_check" CHECK ("start_min" < "end_min");

-- Tenancy (ADR-020)
ALTER TABLE "tt_covers" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "tt_covers" USING ("school_id" = app_school_id())
  WITH CHECK ("school_id" = app_school_id());
