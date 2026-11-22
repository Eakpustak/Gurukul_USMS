
-- CreateTable
CREATE TABLE "student_corrections" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "changes" JSONB NOT NULL,
    "reason" TEXT NOT NULL,
    "requested_by" UUID,
    "requested_by_guardian_id" UUID,
    "evidence_document_id" UUID,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ,
    "decision_note" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "student_corrections_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "student_corrections_status_created_at_idx" ON "student_corrections"("status", "created_at");

-- CreateIndex
CREATE INDEX "student_corrections_student_id_created_at_idx" ON "student_corrections"("student_id", "created_at");

-- CreateIndex
CREATE INDEX "student_corrections_requested_by_idx" ON "student_corrections"("requested_by");

-- AddForeignKey
ALTER TABLE "student_corrections" ADD CONSTRAINT "student_corrections_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_corrections" ADD CONSTRAINT "student_corrections_requested_by_guardian_id_fkey" FOREIGN KEY ("requested_by_guardian_id") REFERENCES "guardians"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_corrections" ADD CONSTRAINT "student_corrections_evidence_document_id_fkey" FOREIGN KEY ("evidence_document_id") REFERENCES "student_documents"("id") ON DELETE SET NULL ON UPDATE CASCADE;


ALTER TABLE "student_corrections" ADD CONSTRAINT "student_corrections_status_check" CHECK ("status" IN ('pending', 'approved', 'rejected', 'withdrawn'));
