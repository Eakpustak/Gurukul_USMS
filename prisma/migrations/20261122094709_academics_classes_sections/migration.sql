-- CreateTable
CREATE TABLE "classes" (
    "id" UUID NOT NULL,
    "academic_year_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "stream" TEXT,
    "sort_order" INTEGER NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "classes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sections" (
    "id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "capacity" INTEGER,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "sections_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "classes_academic_year_id_sort_order_idx" ON "classes"("academic_year_id", "sort_order");

-- CreateIndex
CREATE UNIQUE INDEX "sections_class_id_name_key" ON "sections"("class_id", "name");

-- AddForeignKey
ALTER TABLE "classes" ADD CONSTRAINT "classes_academic_year_id_fkey" FOREIGN KEY ("academic_year_id") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sections" ADD CONSTRAINT "sections_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- One "8" (or one "11 Science") per year. NULLS NOT DISTINCT so unstreamed classes can't repeat (PG ≥ 15).
CREATE UNIQUE INDEX "classes_year_name_stream_key" ON "classes" ("academic_year_id", "name", "stream") NULLS NOT DISTINCT;

ALTER TABLE "classes" ADD CONSTRAINT "classes_stream_check" CHECK ("stream" IS NULL OR "stream" IN ('science', 'commerce', 'arts'));
ALTER TABLE "sections" ADD CONSTRAINT "sections_capacity_check" CHECK ("capacity" IS NULL OR "capacity" > 0);
