-- Certificates slice 2: Transfer Certificates and duplicate copies (certificates.md §13 (11)–(14)).
ALTER TABLE "cer_certificates" ADD COLUMN "details" JSONB;
ALTER TABLE "cer_certificates" ADD COLUMN "left_on" DATE;
ALTER TABLE "cer_certificates" ADD COLUMN "dues_paise" INTEGER;
ALTER TABLE "cer_certificates" ADD COLUMN "dues_override_reason" TEXT;

ALTER TABLE "cer_certificates" DROP CONSTRAINT "cer_certificates_type";
ALTER TABLE "cer_certificates" ADD CONSTRAINT "cer_certificates_type" CHECK ("type" IN ('bonafide', 'character', 'tc'));
ALTER TABLE "cer_certificates" DROP CONSTRAINT "cer_certificates_conduct";
ALTER TABLE "cer_certificates" ADD CONSTRAINT "cer_certificates_conduct" CHECK (
  ("type" IN ('character', 'tc')) = ("conduct" IS NOT NULL)
  AND ("conduct" IS NULL OR "conduct" IN ('excellent', 'very_good', 'good', 'satisfactory'))
);
-- A TC carries its leaving date and the office's typed fields; nothing else does.
ALTER TABLE "cer_certificates" ADD CONSTRAINT "cer_certificates_tc" CHECK (
  ("type" = 'tc') = ("left_on" IS NOT NULL AND "details" IS NOT NULL)
);
-- Dues owed when issued (TCs only), and the principal's reason when issued anyway.
ALTER TABLE "cer_certificates" ADD CONSTRAINT "cer_certificates_dues" CHECK (
  ("dues_paise" IS NULL OR ("type" = 'tc' AND "dues_paise" >= 0))
  AND ("dues_override_reason" IS NULL OR "dues_paise" > 0)
);
-- One TC in the works or issued per student (a cancelled one can be replaced).
CREATE UNIQUE INDEX "cer_certificates_one_tc" ON "cer_certificates"("school_id", "student_id")
  WHERE "type" = 'tc' AND "status" IN ('requested', 'issued');

-- Duplicate copies of an issued certificate (lost originals), numbered per certificate.
CREATE TABLE "cer_copies" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "certificate_id" UUID NOT NULL,
    "copy_no" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "issued_by" UUID,
    "issued_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cer_copies_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "cer_copies_copy_no" CHECK ("copy_no" > 0)
);
CREATE UNIQUE INDEX "cer_copies_certificate_id_copy_no_key" ON "cer_copies"("certificate_id", "copy_no");
CREATE INDEX "cer_copies_school_id_idx" ON "cer_copies"("school_id");
ALTER TABLE "cer_copies" ADD CONSTRAINT "cer_copies_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cer_copies" ADD CONSTRAINT "cer_copies_certificate_id_fkey" FOREIGN KEY ("certificate_id") REFERENCES "cer_certificates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
REVOKE DELETE, UPDATE ON "cer_copies" FROM usms_app;
ALTER TABLE "cer_copies" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "cer_copies" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
