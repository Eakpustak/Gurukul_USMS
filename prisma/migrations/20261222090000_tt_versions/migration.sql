-- Timetable module slice 3: versions with a start date (docs/modules/timetable.md §5, §13 (4)).
-- Bells and lessons move onto a version. Existing ones become each school's first version:
-- published from the start of the year its lessons are in (else the current, else the latest year).

-- CreateTable
CREATE TABLE "tt_versions" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "academic_year_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "starts_on" DATE,
    "published_at" TIMESTAMPTZ,
    "published_by" UUID,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "tt_versions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "tt_versions_academic_year_id_idx" ON "tt_versions"("academic_year_id");
CREATE UNIQUE INDEX "tt_versions_name_key" ON "tt_versions"("academic_year_id", lower("name"));
CREATE UNIQUE INDEX "tt_versions_start_key" ON "tt_versions"("academic_year_id", "starts_on") WHERE "status" = 'published';

-- AddForeignKey
ALTER TABLE "tt_versions" ADD CONSTRAINT "tt_versions_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tt_versions" ADD CONSTRAINT "tt_versions_academic_year_id_fkey" FOREIGN KEY ("academic_year_id") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "tt_versions" ADD CONSTRAINT "tt_versions_status" CHECK ("status" IN ('draft', 'published'));
ALTER TABLE "tt_versions" ADD CONSTRAINT "tt_versions_published_start" CHECK ("status" = 'draft' OR "starts_on" IS NOT NULL);
ALTER TABLE "tt_versions" ADD CONSTRAINT "tt_versions_name_len" CHECK (char_length("name") BETWEEN 2 AND 40);

ALTER TABLE "tt_versions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "tt_versions" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());

-- Bells and lessons get their version.
ALTER TABLE "tt_bell_schedules" ADD COLUMN "version_id" UUID;
ALTER TABLE "tt_lessons" ADD COLUMN "version_id" UUID;

-- Backfill: one published version per school that has bells or lessons. Migrations run as the
-- table owner, so RLS doesn't hide other schools' rows here.
CREATE TEMP TABLE "_tt_first" AS
SELECT s."school_id",
       gen_random_uuid() AS "version_id",
       coalesce(
         (SELECT l."academic_year_id" FROM "tt_lessons" l
           JOIN "academic_years" y ON y."id" = l."academic_year_id"
          WHERE l."school_id" = s."school_id" ORDER BY y."start_date" DESC LIMIT 1),
         (SELECT y."id" FROM "academic_years" y
           WHERE y."school_id" = s."school_id" ORDER BY y."is_current" DESC, y."start_date" DESC LIMIT 1)
       ) AS "academic_year_id"
  FROM (SELECT DISTINCT "school_id" FROM "tt_bell_schedules"
        UNION SELECT DISTINCT "school_id" FROM "tt_lessons") s;

INSERT INTO "tt_versions" ("id", "school_id", "academic_year_id", "name", "status", "starts_on", "published_at", "updated_at")
SELECT f."version_id", f."school_id", f."academic_year_id", 'Timetable', 'published', y."start_date", now(), now()
  FROM "_tt_first" f JOIN "academic_years" y ON y."id" = f."academic_year_id";

UPDATE "tt_bell_schedules" b SET "version_id" = f."version_id"
  FROM "_tt_first" f WHERE f."school_id" = b."school_id" AND f."academic_year_id" IS NOT NULL;
UPDATE "tt_lessons" l SET "version_id" = f."version_id"
  FROM "_tt_first" f WHERE f."school_id" = l."school_id" AND f."academic_year_id" = l."academic_year_id";

-- Left without a version: lessons of an earlier year (their bell now belongs to the first
-- version) and bells of a school with no year. Neither can be shown any more.
DELETE FROM "tt_lessons" WHERE "version_id" IS NULL;
DELETE FROM "tt_bell_schedules" WHERE "version_id" IS NULL;
DROP TABLE "_tt_first";

ALTER TABLE "tt_bell_schedules" ALTER COLUMN "version_id" SET NOT NULL;
ALTER TABLE "tt_lessons" ALTER COLUMN "version_id" SET NOT NULL;

-- Bells: names and the default are per version now.
DROP INDEX "tt_bell_schedules_school_id_idx";
DROP INDEX "tt_bell_schedules_name_key";
DROP INDEX "tt_bell_schedules_default_key";
CREATE INDEX "tt_bell_schedules_version_id_idx" ON "tt_bell_schedules"("version_id");
CREATE UNIQUE INDEX "tt_bell_schedules_name_key" ON "tt_bell_schedules"("version_id", lower("name"));
CREATE UNIQUE INDEX "tt_bell_schedules_default_key" ON "tt_bell_schedules"("version_id") WHERE "is_default";
ALTER TABLE "tt_bell_schedules" ADD CONSTRAINT "tt_bell_schedules_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "tt_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Lessons: the version replaces the year.
DROP INDEX "tt_lessons_academic_year_id_weekday_idx";
ALTER TABLE "tt_lessons" DROP CONSTRAINT "tt_lessons_academic_year_id_fkey";
ALTER TABLE "tt_lessons" DROP COLUMN "academic_year_id";
CREATE INDEX "tt_lessons_version_id_weekday_idx" ON "tt_lessons"("version_id", "weekday");
ALTER TABLE "tt_lessons" ADD CONSTRAINT "tt_lessons_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "tt_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
