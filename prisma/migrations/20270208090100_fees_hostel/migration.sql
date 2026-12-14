-- Hostel fees through fees (hostel.md §13 (2)): a 'hostel' head charged per boarder per month,
-- like transport. Months charged are kept per source.

ALTER TABLE "fees_heads" DROP CONSTRAINT "fees_heads_source";
ALTER TABLE "fees_heads" ADD CONSTRAINT "fees_heads_source" CHECK (
  "source" IN ('structure', 'transport', 'hostel') AND ("source" = 'structure' OR "frequency" = 'monthly')
);

ALTER TABLE "fees_transport_months" ADD COLUMN "source" TEXT NOT NULL DEFAULT 'transport';
ALTER TABLE "fees_transport_months" ADD CONSTRAINT "fees_transport_months_source" CHECK ("source" IN ('transport', 'hostel'));
DROP INDEX "fees_transport_months_student_month_key";
CREATE UNIQUE INDEX "fees_transport_months_student_month_key" ON "fees_transport_months"("school_id", "student_id", "academic_year_id", "month", "source");
CREATE UNIQUE INDEX "fees_heads_one_hostel" ON "fees_heads"("school_id") WHERE "source" = 'hostel';
