-- Notices to parents: all parents, or parents of children in chosen sections.
ALTER TYPE "NoticeAudience" ADD VALUE 'parents';
ALTER TYPE "NoticeAudience" ADD VALUE 'sections';

ALTER TABLE "comm_notices" ADD COLUMN "audience_sections" UUID[] DEFAULT ARRAY[]::UUID[];

ALTER TABLE "comm_notices" ADD CONSTRAINT "comm_notices_sections_present"
  CHECK ("audience"::text <> 'sections' OR cardinality("audience_sections") > 0);
