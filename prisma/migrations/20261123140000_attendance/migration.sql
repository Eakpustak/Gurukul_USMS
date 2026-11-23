-- attendance (docs/modules/attendance.md): one session per section per school day, one record per student.

-- CreateEnum
CREATE TYPE "AttendanceStatus" AS ENUM ('present', 'absent', 'late', 'half_day', 'leave');

-- CreateTable
CREATE TABLE "att_sessions" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "section_id" UUID NOT NULL,
    "academic_year_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "marked_by" UUID,
    "submitted_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "att_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "att_records" (
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "session_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "status" "AttendanceStatus" NOT NULL,
    "note" TEXT,

    CONSTRAINT "att_records_pkey" PRIMARY KEY ("session_id","student_id")
);

-- CreateIndex
CREATE INDEX "att_sessions_school_id_date_idx" ON "att_sessions"("school_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "att_sessions_section_id_date_key" ON "att_sessions"("section_id", "date");

-- CreateIndex
CREATE INDEX "att_records_student_id_date_idx" ON "att_records"("student_id", "date");

-- AddForeignKey
ALTER TABLE "att_sessions" ADD CONSTRAINT "att_sessions_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "att_sessions" ADD CONSTRAINT "att_sessions_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "sections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "att_sessions" ADD CONSTRAINT "att_sessions_academic_year_id_fkey" FOREIGN KEY ("academic_year_id") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "att_records" ADD CONSTRAINT "att_records_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "att_records" ADD CONSTRAINT "att_records_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "att_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "att_records" ADD CONSTRAINT "att_records_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Notes stay short; statuses come from the enum.
ALTER TABLE "att_records" ADD CONSTRAINT "att_records_note_len" CHECK (char_length("note") <= 200);

-- School isolation (ADR-020).
ALTER TABLE "att_sessions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "att_sessions" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "att_records" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "att_records" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
