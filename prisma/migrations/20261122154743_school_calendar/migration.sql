-- AlterTable
ALTER TABLE "academic_years" ADD COLUMN     "off_saturdays" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
ADD COLUMN     "weekly_off" INTEGER[] DEFAULT ARRAY[0]::INTEGER[];

-- CreateTable
CREATE TABLE "terms" (
    "id" UUID NOT NULL,
    "academic_year_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "terms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "holidays" (
    "id" UUID NOT NULL,
    "academic_year_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "type" TEXT NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "holidays_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "terms_academic_year_id_start_date_idx" ON "terms"("academic_year_id", "start_date");

-- CreateIndex
CREATE INDEX "holidays_academic_year_id_start_date_idx" ON "holidays"("academic_year_id", "start_date");

-- AddForeignKey
ALTER TABLE "terms" ADD CONSTRAINT "terms_academic_year_id_fkey" FOREIGN KEY ("academic_year_id") REFERENCES "academic_years"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holidays" ADD CONSTRAINT "holidays_academic_year_id_fkey" FOREIGN KEY ("academic_year_id") REFERENCES "academic_years"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Hand-written checks (not expressible in Prisma).
ALTER TABLE "academic_years" ADD CONSTRAINT "academic_years_weekly_off_check" CHECK ("weekly_off" <@ ARRAY[0,1,2,3,4,5,6]);
ALTER TABLE "academic_years" ADD CONSTRAINT "academic_years_off_saturdays_check" CHECK ("off_saturdays" <@ ARRAY[1,2,3,4,5]);
ALTER TABLE "terms" ADD CONSTRAINT "terms_dates_check" CHECK ("end_date" >= "start_date");
ALTER TABLE "holidays" ADD CONSTRAINT "holidays_dates_check" CHECK ("end_date" >= "start_date");
ALTER TABLE "holidays" ADD CONSTRAINT "holidays_type_check" CHECK ("type" IN ('national', 'festival', 'vacation', 'closure', 'other'));
