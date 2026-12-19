-- How bright the Light theme is at a school, set in the platform console (ADR-029).
ALTER TABLE "schools"
  ADD COLUMN "light_shade" TEXT NOT NULL DEFAULT 'soft',
  ADD CONSTRAINT "schools_light_shade" CHECK ("light_shade" IN ('soft', 'dim', 'warm', 'white'));
