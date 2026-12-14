-- Library books slice 2 (library-books.md §5): loan rules and loans.

CREATE TABLE "lbk_settings" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "student_books" INTEGER NOT NULL,
    "student_days" INTEGER NOT NULL,
    "staff_books" INTEGER NOT NULL,
    "staff_days" INTEGER NOT NULL,
    "max_renewals" INTEGER NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "lbk_settings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "lbk_settings_limits" CHECK (
      "student_books" BETWEEN 1 AND 10 AND "student_days" BETWEEN 1 AND 60
      AND "staff_books" BETWEEN 1 AND 20 AND "staff_days" BETWEEN 1 AND 120
      AND "max_renewals" BETWEEN 0 AND 5
    )
);
CREATE UNIQUE INDEX "lbk_settings_school_id_key" ON "lbk_settings"("school_id");
ALTER TABLE "lbk_settings" ADD CONSTRAINT "lbk_settings_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
REVOKE DELETE ON "lbk_settings" FROM usms_app;
ALTER TABLE "lbk_settings" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "lbk_settings" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());

CREATE TABLE "lbk_loans" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "copy_id" UUID NOT NULL,
    "borrower_kind" TEXT NOT NULL,
    "student_id" UUID,
    "staff_id" UUID,
    "issued_on" DATE NOT NULL,
    "due_on" DATE NOT NULL,
    "returned_on" DATE,
    "renewals" INTEGER NOT NULL DEFAULT 0,
    "issued_by" UUID,
    "returned_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "lbk_loans_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "lbk_loans_borrower" CHECK (
      ("borrower_kind" = 'student' AND "student_id" IS NOT NULL AND "staff_id" IS NULL)
      OR ("borrower_kind" = 'staff' AND "staff_id" IS NOT NULL AND "student_id" IS NULL)
    ),
    CONSTRAINT "lbk_loans_dates" CHECK (
      "due_on" >= "issued_on" AND ("returned_on" IS NULL OR "returned_on" >= "issued_on")
    ),
    CONSTRAINT "lbk_loans_renewals" CHECK ("renewals" >= 0)
);
-- A copy is out to one borrower at a time.
CREATE UNIQUE INDEX "lbk_loans_open_copy" ON "lbk_loans"("school_id", "copy_id") WHERE "returned_on" IS NULL;
CREATE INDEX "lbk_loans_school_id_returned_on_due_on_idx" ON "lbk_loans"("school_id", "returned_on", "due_on");
CREATE INDEX "lbk_loans_student_id_idx" ON "lbk_loans"("student_id");
CREATE INDEX "lbk_loans_staff_id_idx" ON "lbk_loans"("staff_id");
CREATE INDEX "lbk_loans_copy_id_idx" ON "lbk_loans"("copy_id");
ALTER TABLE "lbk_loans" ADD CONSTRAINT "lbk_loans_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "lbk_loans" ADD CONSTRAINT "lbk_loans_copy_id_fkey" FOREIGN KEY ("copy_id") REFERENCES "lbk_copies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
REVOKE DELETE ON "lbk_loans" FROM usms_app;
ALTER TABLE "lbk_loans" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "lbk_loans" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
