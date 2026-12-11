-- Admissions slice 1: the office register of enquiries and applications (admissions.md §5).
-- CreateTable
CREATE TABLE "adm_applications" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "year_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "stage" TEXT NOT NULL DEFAULT 'enquiry',
    "source" TEXT NOT NULL DEFAULT 'walk_in',
    "first_name" TEXT NOT NULL,
    "last_name" TEXT,
    "dob" DATE,
    "gender" TEXT,
    "previous_school" TEXT,
    "guardian_name" TEXT NOT NULL,
    "guardian_relation" TEXT NOT NULL,
    "guardian_phone" TEXT NOT NULL,
    "guardian_email" TEXT,
    "note" TEXT,
    "stage_note" TEXT,
    "stage_changed_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "stage_changed_by" UUID,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "adm_applications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "adm_applications_school_id_year_id_stage_idx" ON "adm_applications"("school_id", "year_id", "stage");

-- CreateIndex
CREATE INDEX "adm_applications_school_id_year_id_class_id_idx" ON "adm_applications"("school_id", "year_id", "class_id");

-- CreateIndex
CREATE UNIQUE INDEX "adm_applications_school_id_year_id_seq_key" ON "adm_applications"("school_id", "year_id", "seq");

-- AddForeignKey
ALTER TABLE "adm_applications" ADD CONSTRAINT "adm_applications_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adm_applications" ADD CONSTRAINT "adm_applications_year_id_fkey" FOREIGN KEY ("year_id") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adm_applications" ADD CONSTRAINT "adm_applications_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Checks (admissions.md §13 (5))
ALTER TABLE "adm_applications" ADD CONSTRAINT "adm_applications_stage" CHECK ("stage" IN ('enquiry', 'applied', 'test', 'offered', 'waitlisted', 'rejected', 'withdrawn'));
ALTER TABLE "adm_applications" ADD CONSTRAINT "adm_applications_source" CHECK ("source" IN ('walk_in', 'phone', 'online'));
ALTER TABLE "adm_applications" ADD CONSTRAINT "adm_applications_gender" CHECK ("gender" IS NULL OR "gender" IN ('male', 'female', 'other'));
ALTER TABLE "adm_applications" ADD CONSTRAINT "adm_applications_phone" CHECK ("guardian_phone" ~ '^[6-9][0-9]{9}$');
ALTER TABLE "adm_applications" ADD CONSTRAINT "adm_applications_seq" CHECK ("seq" > 0);

-- Row-level security (ADR-020)
ALTER TABLE "adm_applications" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "adm_applications" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
