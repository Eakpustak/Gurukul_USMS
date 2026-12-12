-- Admissions slice 7: the form fee paid online on the public form (admissions.md §13 (30), (36)–(37)).

-- An online order is for a student's fees or for an admission form (an application not made yet).
ALTER TABLE "fees_online_orders" ALTER COLUMN "student_id" DROP NOT NULL,
  ALTER COLUMN "user_id" DROP NOT NULL;
ALTER TABLE "fees_online_orders" ADD COLUMN "purpose" TEXT NOT NULL DEFAULT 'fees',
  ADD COLUMN "application_id" UUID,
  ADD COLUMN "received_from" TEXT,
  ADD COLUMN "for_text" TEXT;
ALTER TABLE "fees_online_orders" ADD CONSTRAINT "fees_online_orders_purpose" CHECK (
  CASE "purpose"
    WHEN 'fees' THEN "student_id" IS NOT NULL AND "user_id" IS NOT NULL AND "application_id" IS NULL
    WHEN 'admission_form' THEN "student_id" IS NULL AND "application_id" IS NOT NULL AND "for_text" IS NOT NULL
    ELSE false
  END
);
-- One order per application: a retry returns it.
CREATE UNIQUE INDEX "fees_online_orders_application_key" ON "fees_online_orders"("school_id", "application_id") WHERE "application_id" IS NOT NULL;

-- A parent's online form waiting for its form fee; becomes the application (same id) once paid.
CREATE TABLE "adm_online_submissions" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "year_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "phone" TEXT,
    "details" JSONB,
    "consent_text" TEXT NOT NULL,
    "consented_at" TIMESTAMPTZ NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "sent_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "adm_online_submissions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "adm_online_submissions_status" CHECK ("status" IN ('pending', 'sent')),
    -- Pending keeps the parent's details; once sent they live on the application only.
    CONSTRAINT "adm_online_submissions_details" CHECK (
      ("status" = 'pending') = ("details" IS NOT NULL AND "phone" IS NOT NULL)
      AND ("status" = 'sent') = ("sent_at" IS NOT NULL)
    )
);
CREATE INDEX "adm_online_submissions_status_created_at_idx" ON "adm_online_submissions"("school_id", "status", "created_at");
ALTER TABLE "adm_online_submissions" ADD CONSTRAINT "adm_online_submissions_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "adm_online_submissions" ADD CONSTRAINT "adm_online_submissions_year_id_fkey" FOREIGN KEY ("year_id") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "adm_online_submissions" ADD CONSTRAINT "adm_online_submissions_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "adm_online_submissions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "adm_online_submissions" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
