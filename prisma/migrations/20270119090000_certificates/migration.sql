-- Certificates slice 1: Bonafide and Character certificates (certificates.md §5, §13).
CREATE TABLE "cer_certificates" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "academic_year_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'requested',
    "purpose" TEXT,
    "conduct" TEXT,
    "remark" TEXT,
    "seq" INTEGER,
    "number" TEXT,
    "verify_code" TEXT,
    "content" JSONB,
    "requested_by" UUID,
    "requested_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ,
    "decline_reason" TEXT,
    "cancelled_by" UUID,
    "cancelled_at" TIMESTAMPTZ,
    "cancel_reason" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "cer_certificates_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "cer_certificates_type" CHECK ("type" IN ('bonafide', 'character')),
    CONSTRAINT "cer_certificates_status" CHECK ("status" IN ('requested', 'issued', 'declined', 'cancelled')),
    CONSTRAINT "cer_certificates_purpose" CHECK (("type" = 'bonafide') = ("purpose" IS NOT NULL)),
    CONSTRAINT "cer_certificates_conduct" CHECK (
      ("type" = 'character') = ("conduct" IS NOT NULL)
      AND ("conduct" IS NULL OR "conduct" IN ('excellent', 'very_good', 'good', 'satisfactory'))
    ),
    -- Issued (and later cancelled) ones carry their number, verify code and frozen content.
    CONSTRAINT "cer_certificates_issued" CHECK (
      ("status" IN ('issued', 'cancelled')) = ("number" IS NOT NULL)
      AND ("number" IS NULL) = ("seq" IS NULL)
      AND ("number" IS NULL) = ("verify_code" IS NULL)
      AND ("number" IS NULL) = ("content" IS NULL)
    ),
    CONSTRAINT "cer_certificates_declined" CHECK (("status" = 'declined') = ("decline_reason" IS NOT NULL)),
    CONSTRAINT "cer_certificates_cancelled" CHECK (("status" = 'cancelled') = ("cancel_reason" IS NOT NULL AND "cancelled_at" IS NOT NULL))
);
CREATE UNIQUE INDEX "cer_certificates_verify_code_key" ON "cer_certificates"("verify_code");
CREATE UNIQUE INDEX "cer_certificates_school_id_number_key" ON "cer_certificates"("school_id", "number");
CREATE INDEX "cer_certificates_school_id_status_idx" ON "cer_certificates"("school_id", "status");
CREATE INDEX "cer_certificates_school_id_student_id_idx" ON "cer_certificates"("school_id", "student_id");
ALTER TABLE "cer_certificates" ADD CONSTRAINT "cer_certificates_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cer_certificates" ADD CONSTRAINT "cer_certificates_academic_year_id_fkey" FOREIGN KEY ("academic_year_id") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Issued certificates are a register: never deleted.
REVOKE DELETE ON "cer_certificates" FROM usms_app;

ALTER TABLE "cer_certificates" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "cer_certificates" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
