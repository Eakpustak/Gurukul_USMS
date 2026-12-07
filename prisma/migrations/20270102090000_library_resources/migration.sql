-- library slice 1: digital resources (files and links) for school-wide, classes or sections (docs/modules/library.md).
CREATE TABLE "lib_resources" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "academic_year_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "kind" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "subject_id" UUID,
    "school_wide" BOOLEAN NOT NULL DEFAULT false,
    "file_id" UUID,
    "file_name" TEXT,
    "mime" TEXT,
    "size" INTEGER,
    "url" TEXT,
    "view_only" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "published_at" TIMESTAMPTZ,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "lib_resources_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "lib_resource_targets" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "resource_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "section_id" UUID,

    CONSTRAINT "lib_resource_targets_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "lib_resources_file_id_key" ON "lib_resources"("file_id");

CREATE INDEX "lib_resources_academic_year_id_status_idx" ON "lib_resources"("academic_year_id", "status");

CREATE INDEX "lib_resource_targets_resource_id_idx" ON "lib_resource_targets"("resource_id");

CREATE INDEX "lib_resource_targets_class_id_idx" ON "lib_resource_targets"("class_id");

CREATE INDEX "lib_resource_targets_section_id_idx" ON "lib_resource_targets"("section_id");

ALTER TABLE "lib_resources" ADD CONSTRAINT "lib_resources_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "lib_resources" ADD CONSTRAINT "lib_resources_academic_year_id_fkey" FOREIGN KEY ("academic_year_id") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "lib_resources" ADD CONSTRAINT "lib_resources_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "lib_resource_targets" ADD CONSTRAINT "lib_resource_targets_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "lib_resource_targets" ADD CONSTRAINT "lib_resource_targets_resource_id_fkey" FOREIGN KEY ("resource_id") REFERENCES "lib_resources"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "lib_resource_targets" ADD CONSTRAINT "lib_resource_targets_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "lib_resource_targets" ADD CONSTRAINT "lib_resource_targets_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "sections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "lib_resources" ADD CONSTRAINT "lib_resources_kind" CHECK ("kind" IN ('file', 'link'));
ALTER TABLE "lib_resources" ADD CONSTRAINT "lib_resources_category" CHECK ("category" IN ('notes', 'worksheet', 'question_paper', 'ebook', 'video', 'other'));
ALTER TABLE "lib_resources" ADD CONSTRAINT "lib_resources_status" CHECK ("status" IN ('draft', 'published', 'archived'));
ALTER TABLE "lib_resources" ADD CONSTRAINT "lib_resources_title_len" CHECK (char_length("title") BETWEEN 3 AND 150);
ALTER TABLE "lib_resources" ADD CONSTRAINT "lib_resources_description_len" CHECK ("description" IS NULL OR char_length("description") <= 2000);
ALTER TABLE "lib_resources" ADD CONSTRAINT "lib_resources_content" CHECK (
  ("kind" = 'file' AND "file_id" IS NOT NULL AND "file_name" IS NOT NULL AND "mime" IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp') AND "size" BETWEEN 1 AND 20971520 AND "url" IS NULL)
  OR ("kind" = 'link' AND "url" ~ '^https://' AND char_length("url") <= 500 AND "file_id" IS NULL));
ALTER TABLE "lib_resources" ADD CONSTRAINT "lib_resources_published" CHECK ("status" = 'draft' OR "published_at" IS NOT NULL);

CREATE UNIQUE INDEX "lib_resource_targets_unique" ON "lib_resource_targets"("resource_id", "class_id", COALESCE("section_id", '00000000-0000-0000-0000-000000000000'::uuid));

ALTER TABLE "lib_resources" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "lib_resources" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "lib_resource_targets" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "lib_resource_targets" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
