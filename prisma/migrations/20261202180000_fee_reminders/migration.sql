-- Fees slice 10: fee reminders; platform daily scheduled runs (docs/modules/fees.md §5).
ALTER TABLE "fees_settings" ADD COLUMN "reminders" JSONB;

CREATE TABLE "fees_reminders" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "student_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "recipients" INTEGER NOT NULL,
    "sent_by" UUID,
    "sent_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fees_reminders_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "scheduled_runs" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "job" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "started_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ,
    "error" TEXT,

    CONSTRAINT "scheduled_runs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "fees_reminders_student_id_sent_at_idx" ON "fees_reminders"("student_id", "sent_at");
CREATE UNIQUE INDEX "scheduled_runs_school_id_job_day_key" ON "scheduled_runs"("school_id", "job", "day");

ALTER TABLE "fees_reminders" ADD CONSTRAINT "fees_reminders_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_reminders" ADD CONSTRAINT "fees_reminders_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "scheduled_runs" ADD CONSTRAINT "scheduled_runs_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "fees_reminders" ADD CONSTRAINT "fees_reminders_kind" CHECK ("kind" IN ('manual', 'before_due', 'overdue'));
ALTER TABLE "fees_reminders" ADD CONSTRAINT "fees_reminders_amount" CHECK ("amount_paise" > 0 AND "recipients" > 0);

ALTER TABLE "fees_reminders" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "fees_reminders" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "scheduled_runs" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "scheduled_runs" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());

REVOKE UPDATE, DELETE ON "fees_reminders" FROM usms_app;
