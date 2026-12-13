-- Transport slice 2: students on a route and stop per year (transport.md §5, §13 (5)–(9)).
CREATE TABLE "tra_riders" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "year_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "route_id" UUID NOT NULL,
    "stop_id" UUID NOT NULL,
    "starts_on" DATE NOT NULL,
    -- Last day riding; null while riding.
    "ends_on" DATE,
    "end_reason" TEXT,
    -- Set when the principal added the student beyond the vehicle's seats.
    "over_seats_reason" TEXT,
    "created_by" UUID,
    "ended_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "tra_riders_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "tra_riders_dates" CHECK ("ends_on" IS NULL OR "ends_on" >= "starts_on"),
    CONSTRAINT "tra_riders_end_reason" CHECK ("end_reason" IS NULL OR char_length("end_reason") <= 300),
    CONSTRAINT "tra_riders_over_seats" CHECK ("over_seats_reason" IS NULL OR char_length("over_seats_reason") BETWEEN 3 AND 300)
);
CREATE INDEX "tra_riders_year_student_idx" ON "tra_riders"("school_id", "year_id", "student_id");
CREATE INDEX "tra_riders_route_idx" ON "tra_riders"("school_id", "route_id");
CREATE INDEX "tra_riders_stop_idx" ON "tra_riders"("school_id", "stop_id");
-- One open span per student and year (overlaps are refused by the service too).
CREATE UNIQUE INDEX "tra_riders_one_open" ON "tra_riders"("school_id", "year_id", "student_id") WHERE "ends_on" IS NULL;
ALTER TABLE "tra_riders" ADD CONSTRAINT "tra_riders_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tra_riders" ADD CONSTRAINT "tra_riders_route_id_fkey" FOREIGN KEY ("route_id") REFERENCES "tra_routes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tra_riders" ADD CONSTRAINT "tra_riders_stop_id_fkey" FOREIGN KEY ("stop_id") REFERENCES "tra_stops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Riding history is kept: spans end, never deleted (transport.md §5).
REVOKE DELETE ON "tra_riders" FROM usms_app;

ALTER TABLE "tra_riders" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "tra_riders" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
