-- Timetable module slice 1: bell schedules, day plans and periods (docs/modules/timetable.md §5).

-- CreateTable
CREATE TABLE "tt_bell_schedules" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "name" TEXT NOT NULL,
    "class_names" TEXT[],
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "tt_bell_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tt_day_plans" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "schedule_id" UUID NOT NULL,
    "weekdays" SMALLINT[],
    "position" SMALLINT NOT NULL,

    CONSTRAINT "tt_day_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tt_periods" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "plan_id" UUID NOT NULL,
    "position" SMALLINT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "start_min" SMALLINT NOT NULL,
    "end_min" SMALLINT NOT NULL,

    CONSTRAINT "tt_periods_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "tt_bell_schedules_school_id_idx" ON "tt_bell_schedules"("school_id");

-- CreateIndex
CREATE INDEX "tt_day_plans_schedule_id_idx" ON "tt_day_plans"("schedule_id");

-- CreateIndex
CREATE INDEX "tt_periods_plan_id_idx" ON "tt_periods"("plan_id");

-- AddForeignKey
ALTER TABLE "tt_bell_schedules" ADD CONSTRAINT "tt_bell_schedules_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tt_day_plans" ADD CONSTRAINT "tt_day_plans_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tt_day_plans" ADD CONSTRAINT "tt_day_plans_schedule_id_fkey" FOREIGN KEY ("schedule_id") REFERENCES "tt_bell_schedules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tt_periods" ADD CONSTRAINT "tt_periods_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tt_periods" ADD CONSTRAINT "tt_periods_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "tt_day_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE UNIQUE INDEX "tt_bell_schedules_name_key" ON "tt_bell_schedules"("school_id", lower("name"));
CREATE UNIQUE INDEX "tt_bell_schedules_default_key" ON "tt_bell_schedules"("school_id") WHERE "is_default";
ALTER TABLE "tt_bell_schedules" ADD CONSTRAINT "tt_bell_schedules_name_len" CHECK (char_length("name") BETWEEN 2 AND 40);
ALTER TABLE "tt_day_plans" ADD CONSTRAINT "tt_day_plans_weekdays" CHECK (cardinality("weekdays") BETWEEN 1 AND 7 AND "weekdays" <@ ARRAY[1,2,3,4,5,6,7]::smallint[]);
ALTER TABLE "tt_periods" ADD CONSTRAINT "tt_periods_kind" CHECK ("kind" IN ('period', 'break'));
ALTER TABLE "tt_periods" ADD CONSTRAINT "tt_periods_name_len" CHECK (char_length("name") BETWEEN 1 AND 30);
ALTER TABLE "tt_periods" ADD CONSTRAINT "tt_periods_times" CHECK ("start_min" >= 0 AND "end_min" <= 1439 AND "end_min" > "start_min");

ALTER TABLE "tt_bell_schedules" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "tt_bell_schedules" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "tt_day_plans" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "tt_day_plans" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "tt_periods" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "tt_periods" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
