-- Fees module slice 2: installment plans and due dates (docs/modules/fees.md §5).
CREATE TABLE "fees_installments" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "academic_year_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "due_on" DATE NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "fees_installments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "fees_head_installments" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "installment_id" UUID NOT NULL,
    "head_id" UUID NOT NULL,
    "periods" INTEGER NOT NULL,

    CONSTRAINT "fees_head_installments_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "fees_installments_school_id_year_name_key" ON "fees_installments"("school_id", "academic_year_id", lower("name"));
CREATE INDEX "fees_installments_academic_year_id_due_on_idx" ON "fees_installments"("academic_year_id", "due_on");
CREATE UNIQUE INDEX "fees_head_installments_installment_id_head_id_key" ON "fees_head_installments"("installment_id", "head_id");
CREATE INDEX "fees_head_installments_head_id_idx" ON "fees_head_installments"("head_id");

ALTER TABLE "fees_installments" ADD CONSTRAINT "fees_installments_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_installments" ADD CONSTRAINT "fees_installments_academic_year_id_fkey" FOREIGN KEY ("academic_year_id") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_head_installments" ADD CONSTRAINT "fees_head_installments_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_head_installments" ADD CONSTRAINT "fees_head_installments_installment_id_fkey" FOREIGN KEY ("installment_id") REFERENCES "fees_installments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "fees_head_installments" ADD CONSTRAINT "fees_head_installments_head_id_fkey" FOREIGN KEY ("head_id") REFERENCES "fees_heads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "fees_installments" ADD CONSTRAINT "fees_installments_name_len" CHECK (char_length("name") BETWEEN 1 AND 40);
ALTER TABLE "fees_head_installments" ADD CONSTRAINT "fees_head_installments_periods" CHECK ("periods" BETWEEN 1 AND 12);

ALTER TABLE "fees_installments" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "fees_installments" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "fees_head_installments" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "fees_head_installments" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
