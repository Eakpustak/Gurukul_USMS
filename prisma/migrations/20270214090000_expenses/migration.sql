-- Expenses slice 1 (expenses.md §5, §13): settings, categories, expenses (never deleted).

-- CreateTable
CREATE TABLE "exp_settings" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "approval_limit_paise" INTEGER NOT NULL DEFAULT 500000,
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "exp_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exp_categories" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "exp_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exp_expenses" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "voucher_no" INTEGER NOT NULL,
    "spent_on" DATE NOT NULL,
    "category_id" UUID NOT NULL,
    "payee" TEXT NOT NULL,
    "description" TEXT,
    "amount_paise" INTEGER NOT NULL,
    "mode" TEXT NOT NULL,
    "ref" TEXT,
    "bill_file_id" UUID,
    "status" TEXT NOT NULL,
    "recorded_by" UUID,
    "recorded_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ,
    "decision_note" TEXT,
    "cancelled_by" UUID,
    "cancelled_at" TIMESTAMPTZ,
    "cancel_reason" TEXT,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "exp_expenses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "exp_settings_school_key" ON "exp_settings"("school_id");

-- CreateIndex
CREATE INDEX "exp_expenses_school_id_spent_on_idx" ON "exp_expenses"("school_id", "spent_on");

-- CreateIndex
CREATE UNIQUE INDEX "exp_expenses_voucher_key" ON "exp_expenses"("school_id", "voucher_no");

-- AddForeignKey
ALTER TABLE "exp_settings" ADD CONSTRAINT "exp_settings_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exp_categories" ADD CONSTRAINT "exp_categories_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exp_expenses" ADD CONSTRAINT "exp_expenses_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exp_expenses" ADD CONSTRAINT "exp_expenses_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "exp_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


CREATE UNIQUE INDEX "exp_categories_name_key" ON "exp_categories" ("school_id", lower("name"));
ALTER TABLE "exp_settings" ADD CONSTRAINT "exp_settings_fields" CHECK ("approval_limit_paise" BETWEEN 0 AND 100000000);
ALTER TABLE "exp_categories" ADD CONSTRAINT "exp_categories_fields" CHECK (char_length("name") BETWEEN 2 AND 60);
ALTER TABLE "exp_expenses" ADD CONSTRAINT "exp_expenses_fields" CHECK (
  "voucher_no" > 0
  AND char_length("payee") BETWEEN 2 AND 120
  AND ("description" IS NULL OR char_length("description") <= 300)
  AND "amount_paise" BETWEEN 100 AND 100000000
  AND "mode" IN ('cash', 'bank', 'upi', 'cheque')
  AND ("mode" = 'cash' OR char_length("ref") BETWEEN 1 AND 40)
  AND "status" IN ('pending', 'counted', 'declined', 'cancelled')
  AND ("status" <> 'declined' OR ("decided_by" IS NOT NULL AND char_length("decision_note") >= 3))
  AND ("status" <> 'cancelled' OR ("cancelled_at" IS NOT NULL AND char_length("cancel_reason") BETWEEN 3 AND 300))
);
REVOKE DELETE ON "exp_settings", "exp_categories", "exp_expenses" FROM usms_app;
ALTER TABLE "exp_settings" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "exp_settings" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "exp_categories" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "exp_categories" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "exp_expenses" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "exp_expenses" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
