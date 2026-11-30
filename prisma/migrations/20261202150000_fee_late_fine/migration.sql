-- Fees module slice 7: late fines and waivers (docs/modules/fees.md §5).
ALTER TABLE "fees_settings" ADD COLUMN "late_fine" JSONB;

CREATE TABLE "fees_fines" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "student_id" UUID NOT NULL,
    "due_id" UUID NOT NULL,
    "gross_paise" INTEGER NOT NULL,
    "waived_paise" INTEGER NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "days_late" INTEGER NOT NULL,
    "rule" JSONB NOT NULL,
    "status" TEXT NOT NULL,
    "posted_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voided_at" TIMESTAMPTZ,

    CONSTRAINT "fees_fines_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "fees_fine_waivers" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "due_id" UUID NOT NULL,
    "fine_id" UUID,
    "amount_paise" INTEGER,
    "waives_all" BOOLEAN NOT NULL DEFAULT false,
    "reason" TEXT NOT NULL,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fees_fine_waivers_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "fees_payment_allocations" ALTER COLUMN "due_id" DROP NOT NULL;
ALTER TABLE "fees_payment_allocations" ADD COLUMN "fine_id" UUID;

CREATE INDEX "fees_fines_student_id_idx" ON "fees_fines"("student_id");
CREATE INDEX "fees_fines_due_id_idx" ON "fees_fines"("due_id");
-- One charged (active) fine per installment due.
CREATE UNIQUE INDEX "fees_fines_active_due_key" ON "fees_fines"("school_id", "due_id") WHERE "status" = 'active';
CREATE INDEX "fees_fine_waivers_due_id_idx" ON "fees_fine_waivers"("due_id");
CREATE INDEX "fees_payment_allocations_fine_id_idx" ON "fees_payment_allocations"("fine_id");

ALTER TABLE "fees_fines" ADD CONSTRAINT "fees_fines_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_fines" ADD CONSTRAINT "fees_fines_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_fines" ADD CONSTRAINT "fees_fines_due_id_fkey" FOREIGN KEY ("due_id") REFERENCES "fees_dues"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_fine_waivers" ADD CONSTRAINT "fees_fine_waivers_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_fine_waivers" ADD CONSTRAINT "fees_fine_waivers_due_id_fkey" FOREIGN KEY ("due_id") REFERENCES "fees_dues"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_fine_waivers" ADD CONSTRAINT "fees_fine_waivers_fine_id_fkey" FOREIGN KEY ("fine_id") REFERENCES "fees_fines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_payment_allocations" ADD CONSTRAINT "fees_payment_allocations_fine_id_fkey" FOREIGN KEY ("fine_id") REFERENCES "fees_fines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "fees_fines" ADD CONSTRAINT "fees_fines_status" CHECK ("status" IN ('active', 'void'));
ALTER TABLE "fees_fines" ADD CONSTRAINT "fees_fines_amounts" CHECK (
    "gross_paise" > 0 AND "waived_paise" >= 0 AND "amount_paise" > 0
    AND "amount_paise" = "gross_paise" - "waived_paise" AND "days_late" > 0
);
ALTER TABLE "fees_fine_waivers" ADD CONSTRAINT "fees_fine_waivers_amount" CHECK (
    ("amount_paise" IS NULL AND "waives_all") OR "amount_paise" > 0
);
ALTER TABLE "fees_fine_waivers" ADD CONSTRAINT "fees_fine_waivers_reason_len" CHECK (char_length("reason") BETWEEN 3 AND 200);
ALTER TABLE "fees_payment_allocations" ADD CONSTRAINT "fees_payment_allocations_target" CHECK (("due_id" IS NULL) <> ("fine_id" IS NULL));

ALTER TABLE "fees_ledger_entries" DROP CONSTRAINT "fees_ledger_entries_kind";
ALTER TABLE "fees_ledger_entries" ADD CONSTRAINT "fees_ledger_entries_kind" CHECK ("kind" IN ('due', 'payment', 'reversal', 'fine', 'waiver', 'fine_void'));

ALTER TABLE "fees_fines" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "fees_fines" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "fees_fine_waivers" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "fees_fine_waivers" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());

-- Fines are never removed (voiding only marks them); waivers are never changed or removed.
REVOKE DELETE ON "fees_fines" FROM usms_app;
REVOKE UPDATE, DELETE ON "fees_fine_waivers" FROM usms_app;
