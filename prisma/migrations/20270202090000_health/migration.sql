-- Health slice 1: each child's health profile, sealed (health.md §5, §13 (1), (4)).
CREATE TABLE "hlt_profiles" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "student_id" UUID NOT NULL,
    -- The profile as JSON sealed with the secrets key (ADR-023); never plain text.
    "sealed" TEXT,
    "has_alert" BOOLEAN NOT NULL DEFAULT false,
    "updated_by" UUID,
    "erased_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "hlt_profiles_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "hlt_profiles_sealed" CHECK ("sealed" IS NULL OR "sealed" LIKE 'v1.%'),
    CONSTRAINT "hlt_profiles_alert" CHECK (NOT "has_alert" OR "sealed" IS NOT NULL),
    CONSTRAINT "hlt_profiles_erased" CHECK ("erased_at" IS NULL OR ("sealed" IS NULL AND NOT "has_alert"))
);
CREATE UNIQUE INDEX "hlt_profiles_school_id_student_id_key" ON "hlt_profiles"("school_id", "student_id");
ALTER TABLE "hlt_profiles" ADD CONSTRAINT "hlt_profiles_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Kept with the student's record; erased in place 3 years after the child leaves (slice 4).
REVOKE DELETE ON "hlt_profiles" FROM usms_app;

ALTER TABLE "hlt_profiles" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "hlt_profiles" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
