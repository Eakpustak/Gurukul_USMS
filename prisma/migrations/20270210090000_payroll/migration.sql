-- Payroll slice 1 (payroll.md §5, §13): pay heads, salary templates, salaries from a month.

-- CreateTable
CREATE TABLE "pay_heads" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "calc" TEXT NOT NULL,
    "is_basic" BOOLEAN NOT NULL DEFAULT false,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "pay_heads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pay_templates" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "pay_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pay_template_lines" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "template_id" UUID NOT NULL,
    "head_id" UUID NOT NULL,
    "amount_paise" INTEGER,
    "percent_bp" INTEGER,

    CONSTRAINT "pay_template_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pay_salaries" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "staff_id" UUID NOT NULL,
    "from_month" DATE NOT NULL,
    "template_id" UUID,
    "note" TEXT,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "pay_salaries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pay_salary_lines" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "salary_id" UUID NOT NULL,
    "head_id" UUID NOT NULL,
    "amount_paise" INTEGER,
    "percent_bp" INTEGER,

    CONSTRAINT "pay_salary_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "pay_heads_name_key" ON "pay_heads"("school_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "pay_templates_name_key" ON "pay_templates"("school_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "pay_template_lines_head_key" ON "pay_template_lines"("template_id", "head_id");

-- CreateIndex
CREATE UNIQUE INDEX "pay_salaries_month_key" ON "pay_salaries"("school_id", "staff_id", "from_month");

-- CreateIndex
CREATE UNIQUE INDEX "pay_salary_lines_head_key" ON "pay_salary_lines"("salary_id", "head_id");

-- AddForeignKey
ALTER TABLE "pay_heads" ADD CONSTRAINT "pay_heads_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_templates" ADD CONSTRAINT "pay_templates_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_template_lines" ADD CONSTRAINT "pay_template_lines_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_template_lines" ADD CONSTRAINT "pay_template_lines_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "pay_templates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_template_lines" ADD CONSTRAINT "pay_template_lines_head_id_fkey" FOREIGN KEY ("head_id") REFERENCES "pay_heads"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_salaries" ADD CONSTRAINT "pay_salaries_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_salary_lines" ADD CONSTRAINT "pay_salary_lines_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_salary_lines" ADD CONSTRAINT "pay_salary_lines_salary_id_fkey" FOREIGN KEY ("salary_id") REFERENCES "pay_salaries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_salary_lines" ADD CONSTRAINT "pay_salary_lines_head_id_fkey" FOREIGN KEY ("head_id") REFERENCES "pay_heads"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- One Basic per school (payroll.md §5).
CREATE UNIQUE INDEX "pay_heads_basic_key" ON "pay_heads"("school_id") WHERE "is_basic";

-- Checks (payroll.md §5).
ALTER TABLE "pay_heads" ADD CONSTRAINT "pay_heads_fields" CHECK (
  char_length("name") BETWEEN 1 AND 40
  AND "kind" IN ('earning', 'deduction') AND "calc" IN ('fixed', 'percent')
  AND (NOT "is_basic" OR ("kind" = 'earning' AND "calc" = 'fixed'))
);
ALTER TABLE "pay_templates" ADD CONSTRAINT "pay_templates_fields" CHECK (char_length("name") BETWEEN 1 AND 40);
ALTER TABLE "pay_template_lines" ADD CONSTRAINT "pay_template_lines_value" CHECK (
  ("amount_paise" IS NOT NULL AND "percent_bp" IS NULL AND "amount_paise" BETWEEN 0 AND 100000000)
  OR ("amount_paise" IS NULL AND "percent_bp" IS NOT NULL AND "percent_bp" BETWEEN 1 AND 10000)
);
ALTER TABLE "pay_salaries" ADD CONSTRAINT "pay_salaries_fields" CHECK (
  EXTRACT(DAY FROM "from_month") = 1 AND ("note" IS NULL OR char_length("note") <= 300)
);
ALTER TABLE "pay_salary_lines" ADD CONSTRAINT "pay_salary_lines_value" CHECK (
  ("amount_paise" IS NOT NULL AND "percent_bp" IS NULL AND "amount_paise" BETWEEN 0 AND 100000000)
  OR ("amount_paise" IS NULL AND "percent_bp" IS NOT NULL AND "percent_bp" BETWEEN 1 AND 10000)
);

-- Heads, templates and salaries are kept; only their lines are replaced on save.
REVOKE DELETE ON "pay_heads" FROM usms_app;
REVOKE DELETE ON "pay_templates" FROM usms_app;
REVOKE DELETE ON "pay_salaries" FROM usms_app;

ALTER TABLE "pay_heads" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "pay_heads" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "pay_templates" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "pay_templates" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "pay_template_lines" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "pay_template_lines" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "pay_salaries" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "pay_salaries" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "pay_salary_lines" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "pay_salary_lines" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
