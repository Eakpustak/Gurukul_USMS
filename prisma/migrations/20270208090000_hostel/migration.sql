-- Hostel slices 1–4 (hostel.md §5, §13): rooms and beds, stays, night roll-call, outings.

CREATE TABLE "hos_room_types" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "name" TEXT NOT NULL,
    "monthly_fee_paise" INTEGER,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "hos_room_types_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "hos_blocks" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'mixed',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "hos_blocks_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "hos_rooms" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "block_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "floor" TEXT,
    "room_type_id" UUID NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "hos_rooms_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "hos_beds" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "room_id" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "hos_beds_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "hos_stays" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "year_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "bed_id" UUID NOT NULL,
    "starts_on" DATE NOT NULL,
    "ends_on" DATE,
    "end_reason" TEXT,
    "created_by" UUID,
    "ended_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "hos_stays_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "hos_roll_calls" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "block_id" UUID NOT NULL,
    "on_date" DATE NOT NULL,
    "taken_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "hos_roll_calls_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "hos_roll_call_marks" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "roll_call_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "status" TEXT NOT NULL,
    "note" TEXT,
    "alerted_at" TIMESTAMPTZ,

    CONSTRAINT "hos_roll_call_marks_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "hos_outings" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "student_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "leaves_at" TIMESTAMPTZ NOT NULL,
    "returns_by" TIMESTAMPTZ NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'requested',
    "asked_via" TEXT NOT NULL,
    "asked_by" UUID,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ,
    "decision_note" TEXT,
    "left_at" TIMESTAMPTZ,
    "handed_to" TEXT,
    "handed_by" UUID,
    "returned_at" TIMESTAMPTZ,
    "return_noted_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "hos_outings_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "hos_room_types_name_key" ON "hos_room_types"("school_id", "name");

CREATE UNIQUE INDEX "hos_blocks_name_key" ON "hos_blocks"("school_id", "name");

CREATE INDEX "hos_rooms_type_idx" ON "hos_rooms"("school_id", "room_type_id");

CREATE UNIQUE INDEX "hos_rooms_block_name_key" ON "hos_rooms"("school_id", "block_id", "name");

CREATE UNIQUE INDEX "hos_beds_room_label_key" ON "hos_beds"("school_id", "room_id", "label");

CREATE INDEX "hos_stays_year_student_idx" ON "hos_stays"("school_id", "year_id", "student_id");

CREATE INDEX "hos_stays_bed_idx" ON "hos_stays"("school_id", "bed_id");

CREATE UNIQUE INDEX "hos_roll_calls_block_date_key" ON "hos_roll_calls"("school_id", "block_id", "on_date");

CREATE UNIQUE INDEX "hos_roll_call_marks_student_key" ON "hos_roll_call_marks"("school_id", "roll_call_id", "student_id");

CREATE INDEX "hos_outings_student_idx" ON "hos_outings"("school_id", "student_id", "leaves_at");

CREATE INDEX "hos_outings_status_idx" ON "hos_outings"("school_id", "status");

ALTER TABLE "hos_room_types" ADD CONSTRAINT "hos_room_types_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "hos_blocks" ADD CONSTRAINT "hos_blocks_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "hos_rooms" ADD CONSTRAINT "hos_rooms_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "hos_rooms" ADD CONSTRAINT "hos_rooms_block_id_fkey" FOREIGN KEY ("block_id") REFERENCES "hos_blocks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "hos_rooms" ADD CONSTRAINT "hos_rooms_room_type_id_fkey" FOREIGN KEY ("room_type_id") REFERENCES "hos_room_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "hos_beds" ADD CONSTRAINT "hos_beds_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "hos_beds" ADD CONSTRAINT "hos_beds_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "hos_rooms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "hos_stays" ADD CONSTRAINT "hos_stays_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "hos_stays" ADD CONSTRAINT "hos_stays_bed_id_fkey" FOREIGN KEY ("bed_id") REFERENCES "hos_beds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "hos_roll_calls" ADD CONSTRAINT "hos_roll_calls_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "hos_roll_calls" ADD CONSTRAINT "hos_roll_calls_block_id_fkey" FOREIGN KEY ("block_id") REFERENCES "hos_blocks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "hos_roll_call_marks" ADD CONSTRAINT "hos_roll_call_marks_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "hos_roll_call_marks" ADD CONSTRAINT "hos_roll_call_marks_roll_call_id_fkey" FOREIGN KEY ("roll_call_id") REFERENCES "hos_roll_calls"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "hos_outings" ADD CONSTRAINT "hos_outings_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Checks (hostel.md §5).
ALTER TABLE "hos_room_types" ADD CONSTRAINT "hos_room_types_name" CHECK (char_length("name") BETWEEN 1 AND 60);
ALTER TABLE "hos_room_types" ADD CONSTRAINT "hos_room_types_fee" CHECK ("monthly_fee_paise" IS NULL OR "monthly_fee_paise" BETWEEN 1 AND 10000000);
ALTER TABLE "hos_blocks" ADD CONSTRAINT "hos_blocks_name" CHECK (char_length("name") BETWEEN 1 AND 60);
ALTER TABLE "hos_blocks" ADD CONSTRAINT "hos_blocks_kind" CHECK ("kind" IN ('boys', 'girls', 'mixed'));
ALTER TABLE "hos_rooms" ADD CONSTRAINT "hos_rooms_name" CHECK (char_length("name") BETWEEN 1 AND 30);
ALTER TABLE "hos_beds" ADD CONSTRAINT "hos_beds_label" CHECK (char_length("label") BETWEEN 1 AND 10);
ALTER TABLE "hos_stays" ADD CONSTRAINT "hos_stays_dates" CHECK ("ends_on" IS NULL OR "ends_on" >= "starts_on");
ALTER TABLE "hos_stays" ADD CONSTRAINT "hos_stays_end_reason" CHECK ("end_reason" IS NULL OR char_length("end_reason") <= 300);
-- One open stay per student and year, and one open stay per bed (overlaps refused by the service too).
CREATE UNIQUE INDEX "hos_stays_one_open" ON "hos_stays"("school_id", "year_id", "student_id") WHERE "ends_on" IS NULL;
CREATE UNIQUE INDEX "hos_stays_bed_open" ON "hos_stays"("school_id", "bed_id") WHERE "ends_on" IS NULL;
ALTER TABLE "hos_roll_call_marks" ADD CONSTRAINT "hos_roll_call_marks_status" CHECK ("status" IN ('present', 'absent', 'outing'));
ALTER TABLE "hos_roll_call_marks" ADD CONSTRAINT "hos_roll_call_marks_note" CHECK ("note" IS NULL OR char_length("note") <= 200);
ALTER TABLE "hos_outings" ADD CONSTRAINT "hos_outings_kind" CHECK ("kind" IN ('outing', 'home'));
ALTER TABLE "hos_outings" ADD CONSTRAINT "hos_outings_status" CHECK ("status" IN ('requested', 'approved', 'rejected', 'cancelled', 'out', 'returned'));
ALTER TABLE "hos_outings" ADD CONSTRAINT "hos_outings_via" CHECK ("asked_via" IN ('parent', 'warden'));
ALTER TABLE "hos_outings" ADD CONSTRAINT "hos_outings_times" CHECK ("returns_by" > "leaves_at");
ALTER TABLE "hos_outings" ADD CONSTRAINT "hos_outings_reason" CHECK (char_length("reason") BETWEEN 3 AND 300);
ALTER TABLE "hos_outings" ADD CONSTRAINT "hos_outings_flow" CHECK (
  ("status" IN ('out', 'returned')) = ("left_at" IS NOT NULL AND "handed_to" IS NOT NULL)
  AND ("status" = 'returned') = ("returned_at" IS NOT NULL)
);

-- History is kept: nothing is deleted (stays end, outings are cancelled).
REVOKE DELETE ON "hos_room_types" FROM usms_app;
REVOKE DELETE ON "hos_blocks" FROM usms_app;
REVOKE DELETE ON "hos_rooms" FROM usms_app;
REVOKE DELETE ON "hos_beds" FROM usms_app;
REVOKE DELETE ON "hos_stays" FROM usms_app;
REVOKE DELETE ON "hos_roll_calls" FROM usms_app;
REVOKE DELETE ON "hos_roll_call_marks" FROM usms_app;
REVOKE DELETE ON "hos_outings" FROM usms_app;

ALTER TABLE "hos_room_types" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "hos_room_types" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "hos_blocks" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "hos_blocks" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "hos_rooms" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "hos_rooms" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "hos_beds" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "hos_beds" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "hos_stays" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "hos_stays" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "hos_roll_calls" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "hos_roll_calls" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "hos_roll_call_marks" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "hos_roll_call_marks" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "hos_outings" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "hos_outings" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
