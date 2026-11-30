-- Fees module slice 4: raised dues per student and installment, and the student fee ledger
-- (docs/modules/fees.md §5). Dues and the ledger are append-only for the app role.
CREATE TABLE "fees_dues" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "student_id" UUID NOT NULL,
    "installment_id" UUID NOT NULL,
    "class_label" TEXT NOT NULL,
    "total_paise" INTEGER NOT NULL,
    "raised_by" UUID,
    "raised_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fees_dues_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "fees_due_lines" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "due_id" UUID NOT NULL,
    "head_id" UUID NOT NULL,
    "head_name" TEXT NOT NULL,
    "periods" INTEGER NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "off_paise" INTEGER NOT NULL,
    "total_paise" INTEGER NOT NULL,

    CONSTRAINT "fees_due_lines_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "fees_ledger_entries" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "student_id" UUID NOT NULL,
    "academic_year_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "ref_type" TEXT NOT NULL,
    "ref_id" UUID NOT NULL,
    "created_by" UUID,
    "at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fees_ledger_entries_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "fees_dues_student_id_installment_id_key" ON "fees_dues"("student_id", "installment_id");
CREATE INDEX "fees_dues_installment_id_idx" ON "fees_dues"("installment_id");
CREATE UNIQUE INDEX "fees_due_lines_due_id_head_id_key" ON "fees_due_lines"("due_id", "head_id");
CREATE INDEX "fees_due_lines_head_id_idx" ON "fees_due_lines"("head_id");
CREATE INDEX "fees_ledger_entries_student_id_academic_year_id_at_idx" ON "fees_ledger_entries"("student_id", "academic_year_id", "at");

ALTER TABLE "fees_dues" ADD CONSTRAINT "fees_dues_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_dues" ADD CONSTRAINT "fees_dues_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_dues" ADD CONSTRAINT "fees_dues_installment_id_fkey" FOREIGN KEY ("installment_id") REFERENCES "fees_installments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_due_lines" ADD CONSTRAINT "fees_due_lines_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_due_lines" ADD CONSTRAINT "fees_due_lines_due_id_fkey" FOREIGN KEY ("due_id") REFERENCES "fees_dues"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "fees_due_lines" ADD CONSTRAINT "fees_due_lines_head_id_fkey" FOREIGN KEY ("head_id") REFERENCES "fees_heads"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_ledger_entries" ADD CONSTRAINT "fees_ledger_entries_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_ledger_entries" ADD CONSTRAINT "fees_ledger_entries_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_ledger_entries" ADD CONSTRAINT "fees_ledger_entries_academic_year_id_fkey" FOREIGN KEY ("academic_year_id") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "fees_dues" ADD CONSTRAINT "fees_dues_total" CHECK ("total_paise" >= 0);
ALTER TABLE "fees_due_lines" ADD CONSTRAINT "fees_due_lines_amounts" CHECK (
    "periods" BETWEEN 1 AND 12 AND "amount_paise" >= 1 AND "off_paise" BETWEEN 0 AND "amount_paise"
    AND "total_paise" = ("amount_paise" - "off_paise") * "periods"
);
ALTER TABLE "fees_ledger_entries" ADD CONSTRAINT "fees_ledger_entries_kind" CHECK ("kind" IN ('due'));

ALTER TABLE "fees_dues" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "fees_dues" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "fees_due_lines" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "fees_due_lines" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "fees_ledger_entries" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "fees_ledger_entries" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());

-- Raised dues and ledger entries are never changed or removed by request code (role usms_app).
REVOKE UPDATE, DELETE ON "fees_dues", "fees_due_lines", "fees_ledger_entries" FROM usms_app;
