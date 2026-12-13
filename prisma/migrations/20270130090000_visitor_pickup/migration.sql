-- Visitors slice 2: people besides guardians who may collect a child (visitors.md §5, §13 (5)).
CREATE TABLE "vis_pickup_people" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "student_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "relation" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "id_type" TEXT,
    -- Only the last 4 characters of the ID shown; never the whole number.
    "id_last4" TEXT,
    "note" TEXT,
    "photo_file_id" UUID,
    "added_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removed_at" TIMESTAMPTZ,
    "removed_by" UUID,
    "remove_reason" TEXT,
    "updated_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "vis_pickup_people_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "vis_pickup_people_name" CHECK (char_length("name") BETWEEN 2 AND 80),
    CONSTRAINT "vis_pickup_people_relation" CHECK (char_length("relation") BETWEEN 2 AND 40),
    CONSTRAINT "vis_pickup_people_phone" CHECK ("phone" ~ '^[6-9][0-9]{9}$'),
    CONSTRAINT "vis_pickup_people_id_type" CHECK ("id_type" IS NULL OR "id_type" IN ('aadhaar', 'driving_licence', 'voter_id', 'pan', 'passport', 'staff_card', 'other')),
    CONSTRAINT "vis_pickup_people_id_last4" CHECK ("id_last4" IS NULL OR "id_last4" ~ '^[A-Z0-9]{4}$'),
    CONSTRAINT "vis_pickup_people_id_both" CHECK (("id_type" IS NULL) = ("id_last4" IS NULL)),
    CONSTRAINT "vis_pickup_people_removed" CHECK (("removed_at" IS NULL) = ("remove_reason" IS NULL) AND ("remove_reason" IS NULL OR char_length("remove_reason") BETWEEN 3 AND 200))
);
CREATE INDEX "vis_pickup_people_school_id_student_id_idx" ON "vis_pickup_people"("school_id", "student_id");
-- A mobile appears at most once on a child's live list.
CREATE UNIQUE INDEX "vis_pickup_people_live_phone" ON "vis_pickup_people"("school_id", "student_id", "phone") WHERE "removed_at" IS NULL;
ALTER TABLE "vis_pickup_people" ADD CONSTRAINT "vis_pickup_people_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The list keeps its history: people are removed, never deleted.
REVOKE DELETE ON "vis_pickup_people" FROM usms_app;

ALTER TABLE "vis_pickup_people" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "vis_pickup_people" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
