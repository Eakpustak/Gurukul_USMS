-- Health slice 2: parents' suggested changes to a child's health profile (health.md §5, §13 (2), (5)–(8)).
CREATE TABLE "hlt_suggestions" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "student_id" UUID NOT NULL,
    -- Only the changed fields and the parent's note, sealed with the secrets key (ADR-023).
    "sealed" TEXT NOT NULL,
    "fields" TEXT[] NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "asked_by" UUID,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ,
    "decline_reason" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "hlt_suggestions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "hlt_suggestions_sealed" CHECK ("sealed" LIKE 'v1.%'),
    CONSTRAINT "hlt_suggestions_fields" CHECK (cardinality("fields") >= 1),
    CONSTRAINT "hlt_suggestions_status" CHECK ("status" IN ('pending', 'accepted', 'declined', 'withdrawn')),
    CONSTRAINT "hlt_suggestions_decided" CHECK (("status" = 'pending') = ("decided_at" IS NULL)),
    CONSTRAINT "hlt_suggestions_reason" CHECK (
      ("status" = 'declined') = ("decline_reason" IS NOT NULL)
      AND ("decline_reason" IS NULL OR char_length("decline_reason") BETWEEN 3 AND 200)
    )
);
CREATE INDEX "hlt_suggestions_school_id_student_id_created_at_idx" ON "hlt_suggestions"("school_id", "student_id", "created_at");
CREATE INDEX "hlt_suggestions_school_id_status_decided_at_idx" ON "hlt_suggestions"("school_id", "status", "decided_at");
-- One waiting suggestion per child.
CREATE UNIQUE INDEX "hlt_suggestions_one_pending" ON "hlt_suggestions"("school_id", "student_id") WHERE "status" = 'pending';
ALTER TABLE "hlt_suggestions" ADD CONSTRAINT "hlt_suggestions_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

REVOKE DELETE ON "hlt_suggestions" FROM usms_app;

ALTER TABLE "hlt_suggestions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "hlt_suggestions" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
