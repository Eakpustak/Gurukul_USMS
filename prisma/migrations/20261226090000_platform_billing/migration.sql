-- Platform billing (ADR-026), slice 1: catalogue of packages / add-ons and each school's plan.
-- Prices: integer paise per student per academic year, before GST.
CREATE TABLE "platform_billing_products" (
    "id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "modules" TEXT[] NOT NULL DEFAULT '{}',
    "price_paise" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "platform_billing_products_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "platform_billing_products_kind" CHECK ("kind" IN ('package', 'addon')),
    CONSTRAINT "platform_billing_products_status" CHECK ("status" IN ('active', 'archived')),
    CONSTRAINT "platform_billing_products_price" CHECK ("price_paise" >= 0),
    CONSTRAINT "platform_billing_products_modules" CHECK (cardinality("modules") > 0)
);
-- One name per kind, whatever the case.
CREATE UNIQUE INDEX "platform_billing_products_name_key" ON "platform_billing_products"("kind", lower("name"));

CREATE TABLE "platform_billing_plans" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "package_id" UUID NOT NULL,
    "package_price_paise" INTEGER NOT NULL,
    "free_modules" TEXT[] NOT NULL DEFAULT '{}',
    "billing_starts_on" DATE NOT NULL,
    "count_month" INTEGER NOT NULL,
    "count_day" INTEGER NOT NULL,
    "note" TEXT,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "platform_billing_plans_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "platform_billing_plans_price" CHECK ("package_price_paise" >= 0),
    CONSTRAINT "platform_billing_plans_count_month" CHECK ("count_month" BETWEEN 1 AND 12),
    CONSTRAINT "platform_billing_plans_count_day" CHECK ("count_day" BETWEEN 1 AND 31)
);
CREATE UNIQUE INDEX "platform_billing_plans_school_id_key" ON "platform_billing_plans"("school_id");
CREATE INDEX "platform_billing_plans_package_id_idx" ON "platform_billing_plans"("package_id");

CREATE TABLE "platform_billing_plan_addons" (
    "plan_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "price_paise" INTEGER NOT NULL,
    CONSTRAINT "platform_billing_plan_addons_pkey" PRIMARY KEY ("plan_id","product_id"),
    CONSTRAINT "platform_billing_plan_addons_price" CHECK ("price_paise" >= 0)
);
CREATE INDEX "platform_billing_plan_addons_product_id_idx" ON "platform_billing_plan_addons"("product_id");

ALTER TABLE "platform_billing_plans" ADD CONSTRAINT "platform_billing_plans_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "platform_billing_plans" ADD CONSTRAINT "platform_billing_plans_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "platform_billing_products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "platform_billing_plan_addons" ADD CONSTRAINT "platform_billing_plan_addons_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "platform_billing_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "platform_billing_plan_addons" ADD CONSTRAINT "platform_billing_plan_addons_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "platform_billing_products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'usms_app') THEN
    REVOKE ALL ON "platform_billing_products", "platform_billing_plans", "platform_billing_plan_addons" FROM usms_app;
  END IF;
END $$;
