-- Certificates slice 3: Fee certificates (certificates.md §13 (20)–(23)).
ALTER TABLE "cer_certificates" DROP CONSTRAINT "cer_certificates_type";
ALTER TABLE "cer_certificates" ADD CONSTRAINT "cer_certificates_type" CHECK ("type" IN ('bonafide', 'character', 'tc', 'fee'));
-- A TC carries its leaving date; TCs and fee certificates carry the office's fields (period, …).
ALTER TABLE "cer_certificates" DROP CONSTRAINT "cer_certificates_tc";
ALTER TABLE "cer_certificates" ADD CONSTRAINT "cer_certificates_tc" CHECK (
  ("type" = 'tc') = ("left_on" IS NOT NULL)
  AND ("type" IN ('tc', 'fee')) = ("details" IS NOT NULL)
);
