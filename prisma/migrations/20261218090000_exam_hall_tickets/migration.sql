-- Exams module slice 9: hall tickets (docs/modules/exams.md §5, rules §13 (21)–(24)).
ALTER TABLE "exam_settings" ADD COLUMN "ticket_instructions" TEXT;
ALTER TABLE "exam_settings" ADD CONSTRAINT "exam_settings_ticket_instructions_len" CHECK (char_length("ticket_instructions") <= 1500);
