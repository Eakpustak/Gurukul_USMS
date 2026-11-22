-- CreateTable
CREATE TABLE "school_profile" (
    "id" UUID NOT NULL,
    "singleton" BOOLEAN NOT NULL DEFAULT true,
    "name" TEXT NOT NULL,
    "address" TEXT,
    "affiliation_no" TEXT,
    "udise_code" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "website" TEXT,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "school_profile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "academic_years" (
    "id" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "is_current" BOOLEAN NOT NULL DEFAULT false,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "academic_years_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "school_profile_singleton_key" ON "school_profile"("singleton");

-- CreateIndex
CREATE UNIQUE INDEX "academic_years_label_key" ON "academic_years"("label");

-- CreateIndex
CREATE INDEX "academic_years_start_date_idx" ON "academic_years"("start_date");

-- Only one academic year can be current.
CREATE UNIQUE INDEX "academic_years_one_current" ON "academic_years" ("is_current") WHERE "is_current";

-- A year must end after it starts.
ALTER TABLE "academic_years" ADD CONSTRAINT "academic_years_dates_check" CHECK ("end_date" > "start_date");
