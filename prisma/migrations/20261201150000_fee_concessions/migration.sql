-- Fees module slice 3: concessions and the school's fee rules (docs/modules/fees.md §5).
CREATE TABLE "fees_concessions" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "student_id" UUID NOT NULL,
    "academic_year_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "value" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "requested_by" UUID,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ,
    "decision_note" TEXT,
    "cancelled_by" UUID,
    "cancelled_at" TIMESTAMPTZ,
    "cancel_note" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "fees_concessions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "fees_concession_heads" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "concession_id" UUID NOT NULL,
    "head_id" UUID NOT NULL,

    CONSTRAINT "fees_concession_heads_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "fees_settings" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "concession_approval" BOOLEAN NOT NULL DEFAULT true,
    "concession_stacking" TEXT NOT NULL DEFAULT 'stack',
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "fees_settings_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "fees_concessions_academic_year_id_status_idx" ON "fees_concessions"("academic_year_id", "status");
CREATE INDEX "fees_concessions_student_id_academic_year_id_idx" ON "fees_concessions"("student_id", "academic_year_id");
CREATE UNIQUE INDEX "fees_concession_heads_concession_id_head_id_key" ON "fees_concession_heads"("concession_id", "head_id");
CREATE INDEX "fees_concession_heads_head_id_idx" ON "fees_concession_heads"("head_id");
CREATE UNIQUE INDEX "fees_settings_school_id_key" ON "fees_settings"("school_id");

ALTER TABLE "fees_concessions" ADD CONSTRAINT "fees_concessions_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_concessions" ADD CONSTRAINT "fees_concessions_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_concessions" ADD CONSTRAINT "fees_concessions_academic_year_id_fkey" FOREIGN KEY ("academic_year_id") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_concession_heads" ADD CONSTRAINT "fees_concession_heads_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_concession_heads" ADD CONSTRAINT "fees_concession_heads_concession_id_fkey" FOREIGN KEY ("concession_id") REFERENCES "fees_concessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "fees_concession_heads" ADD CONSTRAINT "fees_concession_heads_head_id_fkey" FOREIGN KEY ("head_id") REFERENCES "fees_heads"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fees_settings" ADD CONSTRAINT "fees_settings_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "fees_concessions" ADD CONSTRAINT "fees_concessions_kind" CHECK ("kind" IN ('sibling', 'staff_ward', 'rte', 'merit', 'other'));
ALTER TABLE "fees_concessions" ADD CONSTRAINT "fees_concessions_status" CHECK ("status" IN ('pending', 'approved', 'rejected', 'cancelled'));
ALTER TABLE "fees_concessions" ADD CONSTRAINT "fees_concessions_value" CHECK (
    ("mode" = 'percent' AND "value" BETWEEN 1 AND 10000) OR
    ("mode" = 'flat' AND "value" BETWEEN 1 AND 100000000)
);
ALTER TABLE "fees_concessions" ADD CONSTRAINT "fees_concessions_reason_len" CHECK (char_length("reason") BETWEEN 3 AND 200);
ALTER TABLE "fees_settings" ADD CONSTRAINT "fees_settings_stacking" CHECK ("concession_stacking" IN ('stack', 'biggest'));

ALTER TABLE "fees_concessions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "fees_concessions" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "fees_concession_heads" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "fees_concession_heads" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "fees_settings" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "fees_settings" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
