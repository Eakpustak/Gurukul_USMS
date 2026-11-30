-- Fees module slice 6: day-end cashbook per collector (docs/modules/fees.md §5).
CREATE TABLE "fees_cash_outs" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "collector_id" UUID NOT NULL,
    "day" DATE NOT NULL,
    "kind" TEXT NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "note" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fees_cash_outs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "fees_cash_closes" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "collector_id" UUID NOT NULL,
    "day" DATE NOT NULL,
    "status" TEXT NOT NULL,
    "opening_paise" INTEGER NOT NULL,
    "cash_in_paise" INTEGER NOT NULL,
    "cash_cancelled_paise" INTEGER NOT NULL,
    "cash_out_paise" INTEGER NOT NULL,
    "expected_paise" INTEGER NOT NULL,
    "counted_paise" INTEGER NOT NULL,
    "difference_paise" INTEGER NOT NULL,
    "by_mode" JSONB NOT NULL,
    "total_paise" INTEGER NOT NULL,
    "reason" TEXT,
    "closed_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approved_by" UUID,
    "approved_at" TIMESTAMPTZ,
    "approval_note" TEXT,
    "reopened_by" UUID,
    "reopened_at" TIMESTAMPTZ,
    "reopen_reason" TEXT,

    CONSTRAINT "fees_cash_closes_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "fees_cash_outs_collector_id_day_idx" ON "fees_cash_outs"("collector_id", "day");
CREATE INDEX "fees_cash_closes_collector_id_day_idx" ON "fees_cash_closes"("collector_id", "day");
CREATE INDEX "fees_cash_closes_day_idx" ON "fees_cash_closes"("day");
-- One live close per collector and day; reopened ones stay for the record.
CREATE UNIQUE INDEX "fees_cash_closes_live_key" ON "fees_cash_closes"("school_id", "collector_id", "day") WHERE "status" <> 'reopened';

ALTER TABLE "fees_cash_outs" ADD CONSTRAINT "fees_cash_outs_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_cash_closes" ADD CONSTRAINT "fees_cash_closes_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "fees_cash_outs" ADD CONSTRAINT "fees_cash_outs_kind" CHECK ("kind" IN ('handover', 'bank_deposit'));
ALTER TABLE "fees_cash_outs" ADD CONSTRAINT "fees_cash_outs_amount" CHECK ("amount_paise" BETWEEN 1 AND 1000000000);
ALTER TABLE "fees_cash_closes" ADD CONSTRAINT "fees_cash_closes_status" CHECK ("status" IN ('closed', 'awaiting_approval', 'reopened'));
ALTER TABLE "fees_cash_closes" ADD CONSTRAINT "fees_cash_closes_sums" CHECK (
    "expected_paise" = "opening_paise" + "cash_in_paise" - "cash_cancelled_paise" - "cash_out_paise"
    AND "difference_paise" = "counted_paise" - "expected_paise"
    AND "counted_paise" >= 0
);

ALTER TABLE "fees_cash_outs" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "fees_cash_outs" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "fees_cash_closes" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "fees_cash_closes" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());

-- Cash outs are never changed or removed; closes are never removed (reopening only marks them).
REVOKE UPDATE, DELETE ON "fees_cash_outs" FROM usms_app;
REVOKE DELETE ON "fees_cash_closes" FROM usms_app;
