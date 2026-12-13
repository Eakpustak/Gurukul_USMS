-- Transport slice 3: transport fees raised with each installment (transport.md §13 (10)–(14)).

-- A fee head is charged from class structures, or from Transport (each rider's fare per month).
ALTER TABLE "fees_heads" ADD COLUMN "source" TEXT NOT NULL DEFAULT 'structure';
ALTER TABLE "fees_heads" ADD CONSTRAINT "fees_heads_source" CHECK (
  "source" IN ('structure', 'transport') AND ("source" = 'structure' OR "frequency" = 'monthly')
);
CREATE UNIQUE INDEX "fees_heads_one_transport" ON "fees_heads"("school_id") WHERE "source" = 'transport';

-- A due may carry a head more than once: transport months at different fares, and earlier
-- months caught up under their own name.
DROP INDEX "fees_due_lines_due_id_head_id_key";
CREATE UNIQUE INDEX "fees_due_lines_due_head_name_amount_key" ON "fees_due_lines"("due_id", "head_id", "head_name", "amount_paise");

-- Each month of transport charged to a student, once (a later installment catches up the rest).
CREATE TABLE "fees_transport_months" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "student_id" UUID NOT NULL,
    "academic_year_id" UUID NOT NULL,
    -- YYYY-MM
    "month" TEXT NOT NULL,
    "fare_paise" INTEGER NOT NULL,
    "due_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "fees_transport_months_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "fees_transport_months_month" CHECK ("month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    CONSTRAINT "fees_transport_months_fare" CHECK ("fare_paise" BETWEEN 1 AND 10000000)
);
CREATE UNIQUE INDEX "fees_transport_months_student_month_key" ON "fees_transport_months"("school_id", "student_id", "academic_year_id", "month");
CREATE INDEX "fees_transport_months_due_idx" ON "fees_transport_months"("school_id", "due_id");
ALTER TABLE "fees_transport_months" ADD CONSTRAINT "fees_transport_months_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_transport_months" ADD CONSTRAINT "fees_transport_months_due_id_fkey" FOREIGN KEY ("due_id") REFERENCES "fees_dues"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Charged months are fixed, like the dues they belong to.
REVOKE UPDATE, DELETE ON "fees_transport_months" FROM usms_app;

ALTER TABLE "fees_transport_months" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "fees_transport_months" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
