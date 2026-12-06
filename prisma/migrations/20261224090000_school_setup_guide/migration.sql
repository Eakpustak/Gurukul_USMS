-- Setup guide for new schools: the dashboard checklist can be hidden, and steps marked done by hand.
ALTER TABLE "school_profile" ADD COLUMN "setup_hidden_at" TIMESTAMPTZ,
ADD COLUMN "setup_marked" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
