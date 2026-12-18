-- Inventory slices 1–3 (inventory.md §5, §13): store items and stock, write-offs, assets.

CREATE TABLE "inv_items" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "category" TEXT,
    "reorder_level" INTEGER NOT NULL DEFAULT 0,
    "on_hand" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "inv_items_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "inv_movements" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "item_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "qty" INTEGER NOT NULL,
    "unit_price_paise" INTEGER,
    "supplier" TEXT,
    "bill_no" TEXT,
    "on_date" DATE NOT NULL,
    "to_staff_id" UUID,
    "to_place" TEXT,
    "reason" TEXT,
    "status" TEXT NOT NULL DEFAULT 'done',
    "created_by" UUID,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ,
    "decision_note" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inv_movements_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "inv_assets" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "tag" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT,
    "location" TEXT,
    "custodian_staff_id" UUID,
    "condition" TEXT NOT NULL DEFAULT 'good',
    "purchased_on" DATE,
    "price_paise" INTEGER,
    "supplier" TEXT,
    "bill_no" TEXT,
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'in_use',
    "dispose_reason" TEXT,
    "dispose_asked_by" UUID,
    "disposed_on" DATE,
    "decided_by" UUID,
    "decision_note" TEXT,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "inv_assets_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "inv_items_name_key" ON "inv_items"("school_id", "name");

CREATE INDEX "inv_movements_item_idx" ON "inv_movements"("school_id", "item_id", "created_at");

CREATE INDEX "inv_movements_status_idx" ON "inv_movements"("school_id", "status");

CREATE INDEX "inv_assets_status_idx" ON "inv_assets"("school_id", "status");

CREATE UNIQUE INDEX "inv_assets_tag_key" ON "inv_assets"("school_id", "tag");

ALTER TABLE "inv_items" ADD CONSTRAINT "inv_items_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inv_movements" ADD CONSTRAINT "inv_movements_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inv_movements" ADD CONSTRAINT "inv_movements_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "inv_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inv_assets" ADD CONSTRAINT "inv_assets_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Checks (inventory.md §5).
ALTER TABLE "inv_items" ADD CONSTRAINT "inv_items_fields" CHECK (
  char_length("name") BETWEEN 1 AND 80 AND char_length("unit") BETWEEN 1 AND 20
  AND "reorder_level" >= 0 AND "on_hand" >= 0
);
ALTER TABLE "inv_movements" ADD CONSTRAINT "inv_movements_kind" CHECK (
  ("kind" = 'in' AND "qty" > 0 AND "unit_price_paise" IS NOT NULL AND "unit_price_paise" BETWEEN 0 AND 100000000 AND "status" = 'done')
  OR ("kind" = 'issue' AND "qty" < 0 AND ("to_staff_id" IS NOT NULL OR "to_place" IS NOT NULL) AND "status" = 'done')
  OR ("kind" = 'adjust' AND "qty" <> 0 AND "reason" IS NOT NULL
      AND ("qty" < 0 OR "status" = 'done'))
);
ALTER TABLE "inv_movements" ADD CONSTRAINT "inv_movements_status" CHECK ("status" IN ('done', 'pending', 'rejected'));
ALTER TABLE "inv_movements" ADD CONSTRAINT "inv_movements_reason" CHECK ("reason" IS NULL OR char_length("reason") BETWEEN 3 AND 300);
ALTER TABLE "inv_assets" ADD CONSTRAINT "inv_assets_fields" CHECK (
  char_length("tag") BETWEEN 1 AND 30 AND char_length("name") BETWEEN 1 AND 120
  AND "condition" IN ('new', 'good', 'fair', 'poor', 'broken')
  AND "status" IN ('in_use', 'disposal_pending', 'disposed')
  AND ("price_paise" IS NULL OR "price_paise" BETWEEN 0 AND 1000000000)
  AND (("status" = 'in_use') = ("dispose_reason" IS NULL))
  AND (("status" = 'disposed') = ("disposed_on" IS NOT NULL))
);

-- History is kept: nothing is deleted.
REVOKE DELETE ON "inv_items" FROM usms_app;
REVOKE DELETE ON "inv_movements" FROM usms_app;
REVOKE DELETE ON "inv_assets" FROM usms_app;
ALTER TABLE "inv_items" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "inv_items" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "inv_movements" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "inv_movements" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "inv_assets" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "inv_assets" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
