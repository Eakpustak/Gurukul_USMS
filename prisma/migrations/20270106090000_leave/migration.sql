-- leave slice 1: school leave types with days per year, staff leave requests in half days (docs/modules/leave.md).
CREATE TABLE "lv_types" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "name" TEXT NOT NULL,
    "days_per_year" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "lv_types_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "lv_requests" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "academic_year_id" UUID NOT NULL,
    "staff_id" UUID NOT NULL,
    "type_id" UUID NOT NULL,
    "from_date" DATE NOT NULL,
    "to_date" DATE NOT NULL,
    "half_day" TEXT,
    "halves" INTEGER NOT NULL,
    "unpaid_halves" INTEGER NOT NULL DEFAULT 0,
    "reason" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "applied_by" UUID,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ,
    "decision_note" TEXT,
    "cancelled_by" UUID,
    "cancelled_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "lv_requests_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "lv_requests_staff_id_from_date_idx" ON "lv_requests"("staff_id", "from_date");

CREATE INDEX "lv_requests_status_idx" ON "lv_requests"("status");

ALTER TABLE "lv_types" ADD CONSTRAINT "lv_types_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "lv_requests" ADD CONSTRAINT "lv_requests_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "lv_requests" ADD CONSTRAINT "lv_requests_academic_year_id_fkey" FOREIGN KEY ("academic_year_id") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "lv_requests" ADD CONSTRAINT "lv_requests_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "lv_requests" ADD CONSTRAINT "lv_requests_type_id_fkey" FOREIGN KEY ("type_id") REFERENCES "lv_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE UNIQUE INDEX "lv_types_school_name_key" ON "lv_types"("school_id", lower("name"));
ALTER TABLE "lv_types" ADD CONSTRAINT "lv_types_name_len" CHECK (char_length("name") BETWEEN 2 AND 40);
ALTER TABLE "lv_types" ADD CONSTRAINT "lv_types_days" CHECK ("days_per_year" BETWEEN 0 AND 365);
ALTER TABLE "lv_requests" ADD CONSTRAINT "lv_requests_status" CHECK ("status" IN ('pending', 'approved', 'declined', 'cancelled'));
ALTER TABLE "lv_requests" ADD CONSTRAINT "lv_requests_dates" CHECK ("to_date" >= "from_date");
ALTER TABLE "lv_requests" ADD CONSTRAINT "lv_requests_half_day" CHECK ("half_day" IS NULL OR ("half_day" IN ('first', 'second') AND "from_date" = "to_date" AND "halves" = 1));
ALTER TABLE "lv_requests" ADD CONSTRAINT "lv_requests_halves" CHECK ("halves" > 0 AND "unpaid_halves" BETWEEN 0 AND "halves");
ALTER TABLE "lv_requests" ADD CONSTRAINT "lv_requests_reason_len" CHECK ("reason" IS NULL OR char_length("reason") <= 500);
ALTER TABLE "lv_requests" ADD CONSTRAINT "lv_requests_decided" CHECK ("status" NOT IN ('approved', 'declined') OR "decided_at" IS NOT NULL);

ALTER TABLE "lv_types" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "lv_types" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "lv_requests" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "lv_requests" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
