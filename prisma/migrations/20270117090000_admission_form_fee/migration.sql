-- Admissions slice 6: the admission form fee (admissions.md §13 (28)–(31)).

-- Form fee per class and year, beside the seats (null = no form fee).
ALTER TABLE "adm_class_plans" ADD COLUMN "form_fee_paise" INTEGER;
ALTER TABLE "adm_class_plans" ADD CONSTRAINT "adm_class_plans_form_fee" CHECK ("form_fee_paise" IS NULL OR "form_fee_paise" BETWEEN 100 AND 10000000);

-- A receipt is for a student's fees or for an admission form (an application, not a student).
ALTER TABLE "fees_payments" ALTER COLUMN "student_id" DROP NOT NULL;
ALTER TABLE "fees_payments" ADD COLUMN "purpose" TEXT NOT NULL DEFAULT 'fees',
  ADD COLUMN "application_id" UUID,
  ADD COLUMN "received_from" TEXT,
  ADD COLUMN "for_text" TEXT;
ALTER TABLE "fees_payments" ADD CONSTRAINT "fees_payments_purpose" CHECK (
  CASE "purpose"
    WHEN 'fees' THEN "student_id" IS NOT NULL AND "application_id" IS NULL
    WHEN 'admission_form' THEN "student_id" IS NULL AND "application_id" IS NOT NULL
      AND "for_text" IS NOT NULL AND "mode" IN ('cash', 'upi', 'card', 'online')
    ELSE false
  END
);
-- One paid form fee per application (a cancelled one can be taken again).
CREATE UNIQUE INDEX "fees_payments_form_fee_key" ON "fees_payments"("school_id", "application_id") WHERE "purpose" = 'admission_form' AND "status" = 'paid';

CREATE OR REPLACE FUNCTION fees_payments_guard() RETURNS trigger AS $$
BEGIN
  IF NEW.amount_paise <> OLD.amount_paise OR NEW.student_id IS DISTINCT FROM OLD.student_id
     OR NEW.academic_year_id <> OLD.academic_year_id OR NEW.mode <> OLD.mode
     OR NEW.fee_paise <> OLD.fee_paise OR NEW.gateway IS DISTINCT FROM OLD.gateway
     OR NEW.purpose <> OLD.purpose OR NEW.application_id IS DISTINCT FROM OLD.application_id
     OR NEW.for_text IS DISTINCT FROM OLD.for_text
     OR NEW.received_from IS DISTINCT FROM OLD.received_from
     OR (OLD.receipt_no IS NOT NULL AND NEW.receipt_no IS DISTINCT FROM OLD.receipt_no) THEN
    RAISE EXCEPTION 'fees_payments: amount, fee, gateway, student, application, year, mode and receipt number are fixed' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
