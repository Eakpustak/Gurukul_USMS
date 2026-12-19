-- Teachers marked away by hand for a day (training, duty): they can't substitute that day (timetable.md §13 (12)).
CREATE TABLE "tt_away" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "date" DATE NOT NULL,
    "staff_id" UUID NOT NULL,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tt_away_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "tt_away_school_id_date_staff_id_key" ON "tt_away"("school_id", "date", "staff_id");
CREATE INDEX "tt_away_staff_id_idx" ON "tt_away"("staff_id");
ALTER TABLE "tt_away" ADD CONSTRAINT "tt_away_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tt_away" ADD CONSTRAINT "tt_away_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Tenancy (ADR-020)
ALTER TABLE "tt_away" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "tt_away" USING ("school_id" = app_school_id())
  WITH CHECK ("school_id" = app_school_id());
