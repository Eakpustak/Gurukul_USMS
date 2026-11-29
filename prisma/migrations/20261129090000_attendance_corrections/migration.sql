-- Attendance: teachers' correction requests for past days (docs/modules/attendance.md §corrections).
CREATE TYPE "AttendanceCorrectionStatus" AS ENUM ('pending', 'approved', 'rejected', 'withdrawn');

CREATE TABLE "att_corrections" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "session_id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "changes" JSONB NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "AttendanceCorrectionStatus" NOT NULL DEFAULT 'pending',
    "requested_by" UUID,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ,
    "decision_note" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "att_corrections_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "att_corrections_school_id_status_created_at_idx" ON "att_corrections"("school_id", "status", "created_at");
CREATE INDEX "att_corrections_session_id_idx" ON "att_corrections"("session_id");

ALTER TABLE "att_corrections" ADD CONSTRAINT "att_corrections_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "att_corrections" ADD CONSTRAINT "att_corrections_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "att_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "att_corrections" ADD CONSTRAINT "att_corrections_reason_len" CHECK (char_length("reason") BETWEEN 3 AND 300);
ALTER TABLE "att_corrections" ADD CONSTRAINT "att_corrections_note_len" CHECK ("decision_note" IS NULL OR char_length("decision_note") <= 300);
ALTER TABLE "att_corrections" ADD CONSTRAINT "att_corrections_changes_array" CHECK (jsonb_typeof("changes") = 'array' AND jsonb_array_length("changes") BETWEEN 1 AND 500);
ALTER TABLE "att_corrections" ADD CONSTRAINT "att_corrections_decided" CHECK ("status" NOT IN ('approved', 'rejected') OR "decided_at" IS NOT NULL);

ALTER TABLE "att_corrections" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "att_corrections" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
