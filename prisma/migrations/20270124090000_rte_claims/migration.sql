-- RTE slice 3: the state's rate per child and reimbursement claims per year (rte.md §5, §13 (12)–(18)).
CREATE TABLE "rte_rates" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "year_id" UUID NOT NULL,
    -- Null: the year's rate for every class without its own.
    "class_id" UUID,
    "amount_paise" INTEGER NOT NULL,
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "rte_rates_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "rte_rates_amount" CHECK ("amount_paise" BETWEEN 1 AND 100000000)
);
CREATE UNIQUE INDEX "rte_rates_one" ON "rte_rates"("school_id", "year_id", COALESCE("class_id", '00000000-0000-0000-0000-000000000000'::uuid));
ALTER TABLE "rte_rates" ADD CONSTRAINT "rte_rates_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "rte_claims" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "year_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "total_paise" INTEGER NOT NULL DEFAULT 0,
    "received_paise" INTEGER NOT NULL DEFAULT 0,
    "submitted_on" DATE,
    "submitted_ref" TEXT,
    "submitted_by" UUID,
    "close_reason" TEXT,
    "closed_by" UUID,
    "closed_at" TIMESTAMPTZ,
    "cancel_reason" TEXT,
    "cancelled_by" UUID,
    "cancelled_at" TIMESTAMPTZ,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "rte_claims_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "rte_claims_status" CHECK ("status" IN ('draft', 'submitted', 'received', 'closed', 'cancelled')),
    CONSTRAINT "rte_claims_name" CHECK (char_length("name") BETWEEN 2 AND 60),
    CONSTRAINT "rte_claims_amounts" CHECK ("total_paise" BETWEEN 0 AND 2000000000 AND "received_paise" BETWEEN 0 AND "total_paise"),
    CONSTRAINT "rte_claims_submitted" CHECK (("status" = 'draft' OR ("status" = 'cancelled' AND "submitted_on" IS NULL)) = ("submitted_on" IS NULL)),
    CONSTRAINT "rte_claims_received" CHECK ("status" <> 'received' OR "received_paise" = "total_paise"),
    CONSTRAINT "rte_claims_closed" CHECK (("status" = 'closed') = ("close_reason" IS NOT NULL)),
    CONSTRAINT "rte_claims_cancelled" CHECK (("status" = 'cancelled') = ("cancel_reason" IS NOT NULL))
);
CREATE UNIQUE INDEX "rte_claims_school_id_year_id_seq_key" ON "rte_claims"("school_id", "year_id", "seq");
ALTER TABLE "rte_claims" ADD CONSTRAINT "rte_claims_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "rte_claim_lines" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "claim_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "class_label" TEXT,
    "amount_paise" INTEGER NOT NULL,
    "included" BOOLEAN NOT NULL DEFAULT true,
    "exclude_reason" TEXT,
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "rte_claim_lines_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "rte_claim_lines_amount" CHECK ("amount_paise" BETWEEN 0 AND 100000000),
    CONSTRAINT "rte_claim_lines_excluded" CHECK ("included" = ("exclude_reason" IS NULL))
);
CREATE UNIQUE INDEX "rte_claim_lines_claim_id_student_id_key" ON "rte_claim_lines"("school_id", "claim_id", "student_id");
CREATE INDEX "rte_claim_lines_student_id_idx" ON "rte_claim_lines"("school_id", "student_id");
ALTER TABLE "rte_claim_lines" ADD CONSTRAINT "rte_claim_lines_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "rte_claim_lines" ADD CONSTRAINT "rte_claim_lines_claim_id_fkey" FOREIGN KEY ("claim_id") REFERENCES "rte_claims"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "rte_claim_payments" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "claim_id" UUID NOT NULL,
    "received_on" DATE NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "reference" TEXT,
    "note" TEXT,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voided_at" TIMESTAMPTZ,
    "voided_by" UUID,
    "void_reason" TEXT,
    CONSTRAINT "rte_claim_payments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "rte_claim_payments_amount" CHECK ("amount_paise" BETWEEN 1 AND 2000000000),
    CONSTRAINT "rte_claim_payments_void" CHECK (("voided_at" IS NULL) = ("void_reason" IS NULL))
);
CREATE INDEX "rte_claim_payments_claim_id_idx" ON "rte_claim_payments"("school_id", "claim_id");
ALTER TABLE "rte_claim_payments" ADD CONSTRAINT "rte_claim_payments_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "rte_claim_payments" ADD CONSTRAINT "rte_claim_payments_claim_id_fkey" FOREIGN KEY ("claim_id") REFERENCES "rte_claims"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Claims and their lines are never deleted; a payment is only ever voided (rte.md §5).
REVOKE DELETE ON "rte_claims", "rte_claim_lines" FROM usms_app;
REVOKE UPDATE, DELETE ON "rte_claim_payments" FROM usms_app;
GRANT UPDATE ("voided_at", "voided_by", "void_reason") ON "rte_claim_payments" TO usms_app;

ALTER TABLE "rte_rates" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "rte_rates" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "rte_claims" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "rte_claims" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "rte_claim_lines" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "rte_claim_lines" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "rte_claim_payments" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "rte_claim_payments" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
