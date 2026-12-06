-- Timetable module slice 2: the weekly grid (docs/modules/timetable.md §5).

-- CreateTable
CREATE TABLE "tt_lessons" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "academic_year_id" UUID NOT NULL,
    "weekday" SMALLINT NOT NULL,
    "period_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "staff_id" UUID,
    "group_name" TEXT,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "tt_lessons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tt_lesson_sections" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "lesson_id" UUID NOT NULL,
    "section_id" UUID NOT NULL,

    CONSTRAINT "tt_lesson_sections_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "tt_lessons_academic_year_id_weekday_idx" ON "tt_lessons"("academic_year_id", "weekday");

-- CreateIndex
CREATE INDEX "tt_lessons_period_id_idx" ON "tt_lessons"("period_id");

-- CreateIndex
CREATE INDEX "tt_lessons_staff_id_idx" ON "tt_lessons"("staff_id");

-- CreateIndex
CREATE INDEX "tt_lesson_sections_section_id_idx" ON "tt_lesson_sections"("section_id");

-- CreateIndex
CREATE UNIQUE INDEX "tt_lesson_sections_lesson_id_section_id_key" ON "tt_lesson_sections"("lesson_id", "section_id");

-- AddForeignKey
ALTER TABLE "tt_lessons" ADD CONSTRAINT "tt_lessons_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tt_lessons" ADD CONSTRAINT "tt_lessons_academic_year_id_fkey" FOREIGN KEY ("academic_year_id") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tt_lessons" ADD CONSTRAINT "tt_lessons_period_id_fkey" FOREIGN KEY ("period_id") REFERENCES "tt_periods"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tt_lessons" ADD CONSTRAINT "tt_lessons_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tt_lessons" ADD CONSTRAINT "tt_lessons_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tt_lesson_sections" ADD CONSTRAINT "tt_lesson_sections_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tt_lesson_sections" ADD CONSTRAINT "tt_lesson_sections_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "tt_lessons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tt_lesson_sections" ADD CONSTRAINT "tt_lesson_sections_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "sections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "tt_lessons" ADD CONSTRAINT "tt_lessons_weekday" CHECK ("weekday" BETWEEN 1 AND 7);
ALTER TABLE "tt_lessons" ADD CONSTRAINT "tt_lessons_group_len" CHECK ("group_name" IS NULL OR char_length("group_name") BETWEEN 1 AND 30);

ALTER TABLE "tt_lessons" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "tt_lessons" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "tt_lesson_sections" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "tt_lesson_sections" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
