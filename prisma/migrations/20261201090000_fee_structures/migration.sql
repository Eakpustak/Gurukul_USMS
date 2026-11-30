-- Fees module slice 1: fee heads and class fee structures (docs/modules/fees.md §5). Money in paise.
CREATE TABLE "fees_heads" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "name" TEXT NOT NULL,
    "frequency" TEXT NOT NULL,
    "refundable" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "fees_heads_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "fees_structures" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "class_id" UUID NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "fees_structures_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "fees_structure_items" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "structure_id" UUID NOT NULL,
    "head_id" UUID NOT NULL,
    "amount_paise" INTEGER NOT NULL,

    CONSTRAINT "fees_structure_items_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "fees_heads_school_id_name_key" ON "fees_heads"("school_id", lower("name"));
CREATE UNIQUE INDEX "fees_structures_school_id_class_id_key" ON "fees_structures"("school_id", "class_id");
CREATE UNIQUE INDEX "fees_structure_items_structure_id_head_id_key" ON "fees_structure_items"("structure_id", "head_id");
CREATE INDEX "fees_structure_items_head_id_idx" ON "fees_structure_items"("head_id");

ALTER TABLE "fees_heads" ADD CONSTRAINT "fees_heads_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_structures" ADD CONSTRAINT "fees_structures_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_structures" ADD CONSTRAINT "fees_structures_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "fees_structure_items" ADD CONSTRAINT "fees_structure_items_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_structure_items" ADD CONSTRAINT "fees_structure_items_structure_id_fkey" FOREIGN KEY ("structure_id") REFERENCES "fees_structures"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "fees_structure_items" ADD CONSTRAINT "fees_structure_items_head_id_fkey" FOREIGN KEY ("head_id") REFERENCES "fees_heads"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "fees_heads" ADD CONSTRAINT "fees_heads_frequency" CHECK ("frequency" IN ('once', 'annual', 'half_yearly', 'quarterly', 'monthly'));
ALTER TABLE "fees_heads" ADD CONSTRAINT "fees_heads_name_len" CHECK (char_length("name") BETWEEN 2 AND 60);
ALTER TABLE "fees_structure_items" ADD CONSTRAINT "fees_structure_items_amount" CHECK ("amount_paise" BETWEEN 1 AND 100000000);

ALTER TABLE "fees_heads" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "fees_heads" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "fees_structures" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "fees_structures" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "fees_structure_items" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "fees_structure_items" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
