-- Fees slice 13: one-off charges and reductions of raised dues (docs/modules/fees.md §5).

-- Dues carry their own year, name and due date (installment dues copy the installment's and
-- follow it when it changes; a charge has its own) and the reductions approved so far.
ALTER TABLE "fees_dues" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'installment',
ADD COLUMN "academic_year_id" UUID,
ADD COLUMN "name" TEXT,
ADD COLUMN "due_on" DATE,
ADD COLUMN "reduced_paise" INTEGER NOT NULL DEFAULT 0,
ALTER COLUMN "installment_id" DROP NOT NULL;

UPDATE "fees_dues" d
SET "academic_year_id" = i."academic_year_id", "name" = i."name", "due_on" = i."due_on"
FROM "fees_installments" i
WHERE i."id" = d."installment_id";

ALTER TABLE "fees_dues" ALTER COLUMN "academic_year_id" SET NOT NULL,
ALTER COLUMN "name" SET NOT NULL,
ALTER COLUMN "due_on" SET NOT NULL;

CREATE TABLE "fees_adjustments" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "student_id" UUID NOT NULL,
    "academic_year_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "due_id" UUID,
    "name" TEXT,
    "due_on" DATE,
    "charge_due_id" UUID,
    "amount_paise" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "requested_by" UUID,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ,
    "decision_note" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "fees_adjustments_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "fees_adjustments_charge_due_id_key" ON "fees_adjustments"("charge_due_id");
CREATE INDEX "fees_adjustments_status_created_at_idx" ON "fees_adjustments"("status", "created_at");
CREATE INDEX "fees_adjustments_student_id_academic_year_id_idx" ON "fees_adjustments"("student_id", "academic_year_id");
CREATE INDEX "fees_dues_student_id_academic_year_id_due_on_idx" ON "fees_dues"("student_id", "academic_year_id", "due_on");

ALTER TABLE "fees_dues" ADD CONSTRAINT "fees_dues_academic_year_id_fkey" FOREIGN KEY ("academic_year_id") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_adjustments" ADD CONSTRAINT "fees_adjustments_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_adjustments" ADD CONSTRAINT "fees_adjustments_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_adjustments" ADD CONSTRAINT "fees_adjustments_academic_year_id_fkey" FOREIGN KEY ("academic_year_id") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_adjustments" ADD CONSTRAINT "fees_adjustments_due_id_fkey" FOREIGN KEY ("due_id") REFERENCES "fees_dues"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_adjustments" ADD CONSTRAINT "fees_adjustments_charge_due_id_fkey" FOREIGN KEY ("charge_due_id") REFERENCES "fees_dues"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Checks
ALTER TABLE "fees_dues" ADD CONSTRAINT "fees_dues_kind" CHECK (
    "kind" IN ('installment', 'charge') AND ("kind" = 'installment') = ("installment_id" IS NOT NULL)
);
ALTER TABLE "fees_dues" ADD CONSTRAINT "fees_dues_reduced" CHECK ("reduced_paise" BETWEEN 0 AND "total_paise");
ALTER TABLE "fees_adjustments" ADD CONSTRAINT "fees_adjustments_kind" CHECK (
    ("kind" = 'charge' AND "due_id" IS NULL AND "name" IS NOT NULL AND "due_on" IS NOT NULL)
    OR ("kind" = 'reduce' AND "due_id" IS NOT NULL AND "name" IS NULL AND "due_on" IS NULL AND "charge_due_id" IS NULL)
);
ALTER TABLE "fees_adjustments" ADD CONSTRAINT "fees_adjustments_status" CHECK ("status" IN ('pending', 'approved', 'rejected', 'cancelled'));
ALTER TABLE "fees_adjustments" ADD CONSTRAINT "fees_adjustments_amount" CHECK ("amount_paise" BETWEEN 1 AND 100000000);
-- An approved charge has its due.
ALTER TABLE "fees_adjustments" ADD CONSTRAINT "fees_adjustments_charged" CHECK (
    "kind" <> 'charge' OR ("status" = 'approved') = ("charge_due_id" IS NOT NULL)
);

-- Money released from a reduced due is a negative allocation (slice 13); never zero.
ALTER TABLE "fees_payment_allocations" DROP CONSTRAINT "fees_payment_allocations_amount";
ALTER TABLE "fees_payment_allocations" ADD CONSTRAINT "fees_payment_allocations_amount" CHECK ("amount_paise" <> 0);

ALTER TABLE "fees_ledger_entries" DROP CONSTRAINT "fees_ledger_entries_kind";
ALTER TABLE "fees_ledger_entries" ADD CONSTRAINT "fees_ledger_entries_kind" CHECK ("kind" IN ('due', 'payment', 'reversal', 'fine', 'waiver', 'fine_void', 'charge', 'adjustment'));

-- Dues stay fixed except the copied installment name/date and the reductions total.
GRANT UPDATE ("name", "due_on", "reduced_paise") ON "fees_dues" TO usms_app;

ALTER TABLE "fees_adjustments" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "fees_adjustments" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
REVOKE DELETE ON "fees_adjustments" FROM usms_app;
