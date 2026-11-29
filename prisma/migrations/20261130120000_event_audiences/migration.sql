-- Events slice 2: events for chosen sections (docs/modules/events.md §5).
ALTER TABLE "evt_events" ADD COLUMN "audience_sections" UUID[] NOT NULL DEFAULT ARRAY[]::UUID[];

ALTER TABLE "evt_events" DROP CONSTRAINT "evt_events_audience";
ALTER TABLE "evt_events" ADD CONSTRAINT "evt_events_audience" CHECK ("audience" IN ('everyone', 'staff', 'sections'));
ALTER TABLE "evt_events" ADD CONSTRAINT "evt_events_sections" CHECK (
  ("audience" = 'sections') = (cardinality("audience_sections") BETWEEN 1 AND 100)
);
