-- RTE slice 1: the RTE register and covered heads (rte.md §5).
CREATE TABLE "rte_students" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "student_id" UUID NOT NULL,
    "allotted_on" DATE NOT NULL,
    "allotment_ref" TEXT,
    "note" TEXT,
    "ended_on" DATE,
    "end_reason" TEXT,
    "created_by" UUID,
    "ended_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "rte_students_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "rte_students_ended" CHECK (("ended_on" IS NULL) = ("end_reason" IS NULL)),
    CONSTRAINT "rte_students_dates" CHECK ("ended_on" IS NULL OR "ended_on" >= "allotted_on")
);
CREATE INDEX "rte_students_school_id_student_id_idx" ON "rte_students"("school_id", "student_id");
-- One open RTE record per student.
CREATE UNIQUE INDEX "rte_students_one_open" ON "rte_students"("school_id", "student_id") WHERE "ended_on" IS NULL;
ALTER TABLE "rte_students" ADD CONSTRAINT "rte_students_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "rte_settings" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "head_ids" UUID[] NOT NULL DEFAULT ARRAY[]::UUID[],
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "rte_settings_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "rte_settings_school_id_key" ON "rte_settings"("school_id");
ALTER TABLE "rte_settings" ADD CONSTRAINT "rte_settings_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Records are never deleted (rte.md §5).
REVOKE DELETE ON "rte_students" FROM usms_app;

ALTER TABLE "rte_students" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "rte_students" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "rte_settings" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "rte_settings" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
