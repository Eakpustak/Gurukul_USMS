-- Visitors slice 3: gate passes for children leaving early (visitors.md §5, §13 (6)–(8)).
CREATE TABLE "vis_gate_passes" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "pass_date" DATE NOT NULL,
    "number" INTEGER NOT NULL,
    "student_id" UUID NOT NULL,
    "collector_kind" TEXT NOT NULL,
    "guardian_id" UUID,
    "pickup_person_id" UUID,
    "collector_name" TEXT NOT NULL,
    "collector_relation" TEXT NOT NULL,
    "collector_phone" TEXT NOT NULL,
    "id_type" TEXT,
    -- Only the last 4 characters of the ID shown; never the whole number.
    "id_last4" TEXT,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'requested',
    "requested_by" UUID,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ,
    "decision_note" TEXT,
    "left_at" TIMESTAMPTZ,
    "handed_by" UUID,
    "cancelled_by" UUID,
    "cancel_reason" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "vis_gate_passes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "vis_gate_passes_number" CHECK ("number" >= 1),
    CONSTRAINT "vis_gate_passes_kind" CHECK (
        ("collector_kind" = 'guardian' AND "guardian_id" IS NOT NULL AND "pickup_person_id" IS NULL) OR
        ("collector_kind" = 'listed' AND "pickup_person_id" IS NOT NULL AND "guardian_id" IS NULL) OR
        ("collector_kind" = 'other' AND "guardian_id" IS NULL AND "pickup_person_id" IS NULL AND "id_last4" IS NOT NULL)
    ),
    CONSTRAINT "vis_gate_passes_id_type" CHECK ("id_type" IS NULL OR "id_type" IN ('aadhaar', 'driving_licence', 'voter_id', 'pan', 'passport', 'staff_card', 'other')),
    CONSTRAINT "vis_gate_passes_id_last4" CHECK ("id_last4" IS NULL OR "id_last4" ~ '^[A-Z0-9]{4}$'),
    CONSTRAINT "vis_gate_passes_id_both" CHECK (("id_type" IS NULL) = ("id_last4" IS NULL)),
    CONSTRAINT "vis_gate_passes_reason" CHECK (char_length("reason") BETWEEN 3 AND 200),
    CONSTRAINT "vis_gate_passes_status" CHECK ("status" IN ('requested', 'approved', 'refused', 'left', 'cancelled')),
    CONSTRAINT "vis_gate_passes_decided" CHECK (("status" IN ('requested', 'cancelled')) OR "decided_at" IS NOT NULL),
    CONSTRAINT "vis_gate_passes_refused" CHECK ("status" <> 'refused' OR "decision_note" IS NOT NULL),
    CONSTRAINT "vis_gate_passes_left" CHECK (("status" = 'left') = ("left_at" IS NOT NULL)),
    CONSTRAINT "vis_gate_passes_cancelled" CHECK (("status" = 'cancelled') = ("cancel_reason" IS NOT NULL))
);
CREATE UNIQUE INDEX "vis_gate_passes_school_id_pass_date_number_key" ON "vis_gate_passes"("school_id", "pass_date", "number");
CREATE INDEX "vis_gate_passes_school_id_pass_date_status_idx" ON "vis_gate_passes"("school_id", "pass_date", "status");
CREATE INDEX "vis_gate_passes_school_id_student_id_idx" ON "vis_gate_passes"("school_id", "student_id");
-- One open pass (asked or approved) per child and day.
CREATE UNIQUE INDEX "vis_gate_passes_one_open" ON "vis_gate_passes"("school_id", "student_id", "pass_date") WHERE "status" IN ('requested', 'approved');
ALTER TABLE "vis_gate_passes" ADD CONSTRAINT "vis_gate_passes_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "vis_gate_passes" ADD CONSTRAINT "vis_gate_passes_pickup_person_id_fkey" FOREIGN KEY ("pickup_person_id") REFERENCES "vis_pickup_people"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Passes stay with the student's record.
REVOKE DELETE ON "vis_gate_passes" FROM usms_app;

ALTER TABLE "vis_gate_passes" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "vis_gate_passes" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
