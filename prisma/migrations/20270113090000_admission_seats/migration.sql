-- Admissions slice 2: seats and the test stage per class for a year (admissions.md §13 (8)–(11)).
-- CreateTable
CREATE TABLE "adm_class_plans" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "year_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "seats" INTEGER,
    "test" BOOLEAN NOT NULL DEFAULT false,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "adm_class_plans_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "adm_class_plans_seats_check" CHECK ("seats" IS NULL OR "seats" BETWEEN 0 AND 2000)
);

-- CreateIndex
CREATE UNIQUE INDEX "adm_class_plans_school_id_year_id_class_id_key" ON "adm_class_plans"("school_id", "year_id", "class_id");

-- AddForeignKey
ALTER TABLE "adm_class_plans" ADD CONSTRAINT "adm_class_plans_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adm_class_plans" ADD CONSTRAINT "adm_class_plans_year_id_fkey" FOREIGN KEY ("year_id") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adm_class_plans" ADD CONSTRAINT "adm_class_plans_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Tenancy (ADR-020)
ALTER TABLE "adm_class_plans" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "adm_class_plans" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
