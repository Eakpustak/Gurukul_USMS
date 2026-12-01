-- Fees slice 17: bank statement reconciliation (docs/modules/fees.md §5).

-- CreateTable
CREATE TABLE "fees_bank_statements" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "file_name" TEXT NOT NULL,
    "file_sha256" TEXT NOT NULL,
    "from_date" DATE NOT NULL,
    "to_date" DATE NOT NULL,
    "added" INTEGER NOT NULL,
    "duplicates" INTEGER NOT NULL,
    "uploaded_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fees_bank_statements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fees_bank_lines" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "statement_id" UUID NOT NULL,
    "row" INTEGER NOT NULL,
    "value_date" DATE NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "narration" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "dedupe_key" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'unmatched',
    "charges_paise" INTEGER NOT NULL DEFAULT 0,
    "note" TEXT,
    "auto_matched" BOOLEAN NOT NULL DEFAULT false,
    "resolved_by" UUID,
    "resolved_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fees_bank_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fees_bank_matches" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "line_id" UUID NOT NULL,
    "payment_id" UUID,
    "cash_out_id" UUID,
    "amount_paise" INTEGER NOT NULL,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fees_bank_matches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fees_bank_explained" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "payment_id" UUID,
    "cash_out_id" UUID,
    "note" TEXT NOT NULL,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fees_bank_explained_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "fees_bank_statements_school_id_file_sha256_key" ON "fees_bank_statements"("school_id", "file_sha256");

-- CreateIndex
CREATE INDEX "fees_bank_lines_status_value_date_idx" ON "fees_bank_lines"("status", "value_date");

-- CreateIndex
CREATE UNIQUE INDEX "fees_bank_lines_school_id_dedupe_key_key" ON "fees_bank_lines"("school_id", "dedupe_key");

-- CreateIndex
CREATE UNIQUE INDEX "fees_bank_matches_payment_id_key" ON "fees_bank_matches"("payment_id");

-- CreateIndex
CREATE UNIQUE INDEX "fees_bank_matches_cash_out_id_key" ON "fees_bank_matches"("cash_out_id");

-- CreateIndex
CREATE INDEX "fees_bank_matches_line_id_idx" ON "fees_bank_matches"("line_id");

-- CreateIndex
CREATE UNIQUE INDEX "fees_bank_explained_payment_id_key" ON "fees_bank_explained"("payment_id");

-- CreateIndex
CREATE UNIQUE INDEX "fees_bank_explained_cash_out_id_key" ON "fees_bank_explained"("cash_out_id");

-- AddForeignKey
ALTER TABLE "fees_bank_statements" ADD CONSTRAINT "fees_bank_statements_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fees_bank_lines" ADD CONSTRAINT "fees_bank_lines_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fees_bank_lines" ADD CONSTRAINT "fees_bank_lines_statement_id_fkey" FOREIGN KEY ("statement_id") REFERENCES "fees_bank_statements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fees_bank_matches" ADD CONSTRAINT "fees_bank_matches_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fees_bank_matches" ADD CONSTRAINT "fees_bank_matches_line_id_fkey" FOREIGN KEY ("line_id") REFERENCES "fees_bank_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fees_bank_explained" ADD CONSTRAINT "fees_bank_explained_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Checks
ALTER TABLE "fees_bank_lines" ADD CONSTRAINT "fees_bank_lines_status" CHECK ("status" IN ('unmatched', 'matched', 'explained'));
ALTER TABLE "fees_bank_lines" ADD CONSTRAINT "fees_bank_lines_amount" CHECK ("amount_paise" > 0 AND "charges_paise" >= 0);
ALTER TABLE "fees_bank_lines" ADD CONSTRAINT "fees_bank_lines_note" CHECK ("status" <> 'explained' OR "note" IS NOT NULL);
ALTER TABLE "fees_bank_matches" ADD CONSTRAINT "fees_bank_matches_target" CHECK (("payment_id" IS NULL) <> ("cash_out_id" IS NULL) AND "amount_paise" > 0);
ALTER TABLE "fees_bank_explained" ADD CONSTRAINT "fees_bank_explained_target" CHECK (("payment_id" IS NULL) <> ("cash_out_id" IS NULL));

ALTER TABLE "fees_bank_statements" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "fees_bank_statements" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "fees_bank_lines" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "fees_bank_lines" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "fees_bank_matches" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "fees_bank_matches" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "fees_bank_explained" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "fees_bank_explained" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());

-- Statements and lines are kept; a match can be undone (unmatch), audited.
REVOKE DELETE ON "fees_bank_statements" FROM usms_app;
REVOKE DELETE ON "fees_bank_lines" FROM usms_app;
REVOKE UPDATE, DELETE ON "fees_bank_explained" FROM usms_app;
