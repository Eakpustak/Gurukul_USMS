-- Attendance: parents' leave requests (docs/modules/attendance.md §leave).
CREATE TYPE "LeaveStatus" AS ENUM ('pending', 'approved', 'rejected', 'withdrawn');

CREATE TABLE "att_leave_requests" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "student_id" UUID NOT NULL,
    "from_date" DATE NOT NULL,
    "to_date" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "LeaveStatus" NOT NULL DEFAULT 'pending',
    "requested_by" UUID,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ,
    "decision_note" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "att_leave_requests_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "att_leave_requests_student_id_from_date_idx" ON "att_leave_requests"("student_id", "from_date");
CREATE INDEX "att_leave_requests_school_id_status_created_at_idx" ON "att_leave_requests"("school_id", "status", "created_at");

ALTER TABLE "att_leave_requests" ADD CONSTRAINT "att_leave_requests_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "att_leave_requests" ADD CONSTRAINT "att_leave_requests_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "att_leave_requests" ADD CONSTRAINT "att_leave_requests_dates" CHECK ("to_date" >= "from_date" AND "to_date" - "from_date" < 30);
ALTER TABLE "att_leave_requests" ADD CONSTRAINT "att_leave_requests_reason_len" CHECK (char_length("reason") BETWEEN 3 AND 500);
ALTER TABLE "att_leave_requests" ADD CONSTRAINT "att_leave_requests_note_len" CHECK ("decision_note" IS NULL OR char_length("decision_note") <= 300);
ALTER TABLE "att_leave_requests" ADD CONSTRAINT "att_leave_requests_decided" CHECK ("status" NOT IN ('approved', 'rejected') OR "decided_at" IS NOT NULL);

ALTER TABLE "att_leave_requests" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "att_leave_requests" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
