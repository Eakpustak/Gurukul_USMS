-- Visitors slice 1: the gate register (visitors.md §5, §13 (1)–(2)).
CREATE TABLE "vis_visits" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "visit_date" DATE NOT NULL,
    "number" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "purpose_note" TEXT,
    "to_meet" TEXT NOT NULL,
    "people" INTEGER NOT NULL DEFAULT 1,
    "id_type" TEXT,
    -- Only the last 4 characters of the ID shown; never a full Aadhaar or ID number.
    "id_last4" TEXT,
    "photo_file_id" UUID,
    "in_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "out_at" TIMESTAMPTZ,
    "created_by" UUID,
    "out_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "vis_visits_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "vis_visits_number" CHECK ("number" >= 1),
    CONSTRAINT "vis_visits_people" CHECK ("people" BETWEEN 1 AND 50),
    CONSTRAINT "vis_visits_purpose" CHECK ("purpose" IN ('meeting', 'parent', 'admission', 'delivery', 'official', 'work', 'other')),
    CONSTRAINT "vis_visits_id_type" CHECK ("id_type" IS NULL OR "id_type" IN ('aadhaar', 'driving_licence', 'voter_id', 'pan', 'passport', 'staff_card', 'other')),
    CONSTRAINT "vis_visits_id_last4" CHECK ("id_last4" IS NULL OR "id_last4" ~ '^[A-Z0-9]{4}$'),
    CONSTRAINT "vis_visits_id_both" CHECK (("id_type" IS NULL) = ("id_last4" IS NULL)),
    CONSTRAINT "vis_visits_out" CHECK ("out_at" IS NULL OR "out_at" >= "in_at")
);
CREATE UNIQUE INDEX "vis_visits_school_id_visit_date_number_key" ON "vis_visits"("school_id", "visit_date", "number");
CREATE INDEX "vis_visits_school_id_visit_date_out_at_idx" ON "vis_visits"("school_id", "visit_date", "out_at");
ALTER TABLE "vis_visits" ADD CONSTRAINT "vis_visits_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The register is kept; personal details are erased in place after a year (slice 3).
REVOKE DELETE ON "vis_visits" FROM usms_app;

ALTER TABLE "vis_visits" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "vis_visits" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
