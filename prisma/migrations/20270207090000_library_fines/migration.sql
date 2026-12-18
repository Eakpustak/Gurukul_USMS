-- Library books slices 3–4 (library-books.md §13 (2)–(3)): late fines and lost / damaged copies,
-- raised as one-off dues on the student's fee ledger.

ALTER TABLE "lbk_settings" ADD COLUMN "fine_per_day_paise" INTEGER NOT NULL DEFAULT 100;
ALTER TABLE "lbk_settings" ADD COLUMN "fine_cap_paise" INTEGER;
ALTER TABLE "lbk_settings" ADD COLUMN "lost_amount_paise" INTEGER;
ALTER TABLE "lbk_settings" ADD CONSTRAINT "lbk_settings_money" CHECK (
  "fine_per_day_paise" BETWEEN 0 AND 100000
  AND ("fine_cap_paise" IS NULL OR "fine_cap_paise" BETWEEN 1 AND 10000000)
  AND ("lost_amount_paise" IS NULL OR "lost_amount_paise" BETWEEN 1 AND 10000000)
);

ALTER TABLE "lbk_loans" ADD COLUMN "outcome" TEXT;
ALTER TABLE "lbk_loans" ADD COLUMN "fine_paise" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "lbk_loans" ADD COLUMN "fine_waived_reason" TEXT;
ALTER TABLE "lbk_loans" ADD COLUMN "fine_waived_by" UUID;
ALTER TABLE "lbk_loans" ADD COLUMN "fine_due_id" UUID;
ALTER TABLE "lbk_loans" ADD COLUMN "charge_paise" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "lbk_loans" ADD COLUMN "charge_waived_reason" TEXT;
ALTER TABLE "lbk_loans" ADD COLUMN "charge_waived_by" UUID;
ALTER TABLE "lbk_loans" ADD COLUMN "charge_due_id" UUID;
UPDATE "lbk_loans" SET "outcome" = 'returned' WHERE "returned_on" IS NOT NULL;
ALTER TABLE "lbk_loans" ADD CONSTRAINT "lbk_loans_outcome" CHECK (
  ("returned_on" IS NULL) = ("outcome" IS NULL)
  AND ("outcome" IS NULL OR "outcome" IN ('returned', 'lost', 'damaged'))
);
ALTER TABLE "lbk_loans" ADD CONSTRAINT "lbk_loans_fine" CHECK (
  "fine_paise" >= 0
  AND ("fine_waived_reason" IS NULL OR char_length("fine_waived_reason") BETWEEN 3 AND 200)
  AND NOT ("fine_waived_reason" IS NOT NULL AND "fine_due_id" IS NOT NULL)
  AND ("borrower_kind" = 'student' OR "fine_paise" = 0)
);
ALTER TABLE "lbk_loans" ADD CONSTRAINT "lbk_loans_charge" CHECK (
  "charge_paise" >= 0
  AND ("charge_paise" = 0 OR "outcome" IN ('lost', 'damaged'))
  AND ("charge_waived_reason" IS NULL OR char_length("charge_waived_reason") BETWEEN 3 AND 200)
  AND NOT ("charge_waived_reason" IS NOT NULL AND "charge_due_id" IS NOT NULL)
);
