-- Staff attendance (staff-attendance.md §5, §13): a mark per staff member and school day.

-- CreateTable
CREATE TABLE "sta_marks" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "staff_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "mark" TEXT NOT NULL,
    "note" TEXT,
    "marked_by" UUID,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "sta_marks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sta_marks_school_id_date_idx" ON "sta_marks"("school_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "sta_marks_staff_day_key" ON "sta_marks"("school_id", "staff_id", "date");

-- AddForeignKey
ALTER TABLE "sta_marks" ADD CONSTRAINT "sta_marks_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "sta_marks" ADD CONSTRAINT "sta_marks_fields" CHECK (
  "mark" IN ('present', 'absent', 'half_day', 'late')
  AND ("note" IS NULL OR char_length("note") <= 120)
);
-- A register is corrected, never wiped (history in the audit log).
REVOKE DELETE ON "sta_marks" FROM usms_app;
ALTER TABLE "sta_marks" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "sta_marks" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
