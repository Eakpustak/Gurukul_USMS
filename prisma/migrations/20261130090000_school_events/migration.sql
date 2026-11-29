-- Events module: school events (docs/modules/events.md §5). Holidays stay in core.settings.
CREATE TABLE "evt_events" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "title" TEXT NOT NULL,
    "description" TEXT,
    "location" TEXT,
    "category" TEXT NOT NULL DEFAULT 'other',
    "audience" TEXT NOT NULL DEFAULT 'everyone',
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "start_time" TEXT,
    "end_time" TEXT,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "evt_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "evt_events_school_id_start_date_idx" ON "evt_events"("school_id", "start_date");

ALTER TABLE "evt_events" ADD CONSTRAINT "evt_events_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "evt_events" ADD CONSTRAINT "evt_events_category" CHECK ("category" IN ('ptm', 'exam', 'sports', 'cultural', 'trip', 'meeting', 'celebration', 'other'));
ALTER TABLE "evt_events" ADD CONSTRAINT "evt_events_audience" CHECK ("audience" IN ('everyone', 'staff'));
ALTER TABLE "evt_events" ADD CONSTRAINT "evt_events_dates" CHECK ("end_date" >= "start_date" AND "end_date" - "start_date" < 31);
ALTER TABLE "evt_events" ADD CONSTRAINT "evt_events_title_len" CHECK (char_length("title") BETWEEN 3 AND 120);
ALTER TABLE "evt_events" ADD CONSTRAINT "evt_events_text_len" CHECK (("description" IS NULL OR char_length("description") <= 1000) AND ("location" IS NULL OR char_length("location") <= 120));
ALTER TABLE "evt_events" ADD CONSTRAINT "evt_events_times" CHECK (("start_time" IS NULL OR "start_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') AND ("end_time" IS NULL OR ("start_time" IS NOT NULL AND "end_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')));

ALTER TABLE "evt_events" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "evt_events" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
