-- A school's own primary, secondary and tertiary colours, set in the platform console (ADR-028).
-- Empty = EakPustak's colours.
ALTER TABLE "schools"
  ADD COLUMN "colours" TEXT[] NOT NULL DEFAULT '{}',
  ADD CONSTRAINT "schools_colours"
    CHECK (array_to_string("colours", ',', '-') ~ '^(#[0-9a-f]{6}(,#[0-9a-f]{6}){2})?$');
