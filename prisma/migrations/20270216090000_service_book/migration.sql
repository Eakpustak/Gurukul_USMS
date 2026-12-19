-- Service book (service-book.md §5, §13): written lines, struck out never deleted.

-- CreateTable
CREATE TABLE "sb_entries" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "staff_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "on_date" DATE NOT NULL,
    "title" TEXT NOT NULL,
    "details" TEXT,
    "order_ref" TEXT,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "struck_by" UUID,
    "struck_at" TIMESTAMPTZ,
    "struck_reason" TEXT,

    CONSTRAINT "sb_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sb_entries_school_id_staff_id_on_date_idx" ON "sb_entries"("school_id", "staff_id", "on_date");

-- AddForeignKey
ALTER TABLE "sb_entries" ADD CONSTRAINT "sb_entries_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "sb_entries" ADD CONSTRAINT "sb_entries_fields" CHECK (
  "kind" IN ('post', 'qualification', 'training', 'award', 'disciplinary', 'other')
  AND char_length("title") BETWEEN 2 AND 120
  AND ("details" IS NULL OR char_length("details") <= 1000)
  AND ("order_ref" IS NULL OR char_length("order_ref") <= 60)
);
ALTER TABLE "sb_entries" ADD CONSTRAINT "sb_entries_struck" CHECK (
  ("struck_at" IS NULL AND "struck_reason" IS NULL)
  OR ("struck_at" IS NOT NULL AND char_length("struck_reason") BETWEEN 3 AND 300)
);
REVOKE DELETE ON "sb_entries" FROM usms_app;
ALTER TABLE "sb_entries" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "sb_entries" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
