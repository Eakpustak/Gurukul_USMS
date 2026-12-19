-- Date sheets are published to staff and parents; papers on a closed day carry the principal's reason (exams.md §13 (29)-(32)).
ALTER TABLE "exam_exams" ADD COLUMN "published_at" TIMESTAMPTZ, ADD COLUMN "published_by" UUID;
ALTER TABLE "exam_papers" ADD COLUMN "closed_day_reason" TEXT;

-- Exams that already have papers keep what parents see today (hall tickets).
UPDATE "exam_exams" e SET "published_at" = now()
  WHERE EXISTS (SELECT 1 FROM "exam_papers" p WHERE p."exam_id" = e."id");
