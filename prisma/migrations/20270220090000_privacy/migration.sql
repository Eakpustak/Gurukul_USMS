-- Privacy (privacy.md): notice versions, consents, and requests for a copy or erasure.
ALTER TABLE "students" ADD COLUMN "erased_at" TIMESTAMPTZ;
ALTER TABLE "students" ADD CONSTRAINT "students_erased" CHECK (
  "erased_at" IS NULL OR ("status" <> 'active' AND "photo_file_id" IS NULL AND "address" IS NULL)
);

CREATE TABLE "prv_notices" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "version" INTEGER NOT NULL,
    "body" TEXT NOT NULL,
    "purposes" JSONB NOT NULL,
    "published_by" UUID,
    "published_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "prv_notices_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "prv_notices_version" CHECK ("version" >= 1)
);
CREATE UNIQUE INDEX "prv_notices_school_id_version_key" ON "prv_notices"("school_id", "version");
ALTER TABLE "prv_notices" ADD CONSTRAINT "prv_notices_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "prv_consents" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "student_id" UUID NOT NULL,
    "notice_id" UUID NOT NULL,
    "purpose_key" UUID NOT NULL,
    "purpose_title" TEXT NOT NULL,
    "given" BOOLEAN NOT NULL,
    "channel" TEXT NOT NULL,
    "guardian_id" UUID NOT NULL,
    "guardian_name" TEXT NOT NULL,
    "relation" TEXT NOT NULL,
    "signed_on" DATE,
    "recorded_by" UUID,
    "at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "prv_consents_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "prv_consents_channel" CHECK ("channel" IN ('app', 'paper')),
    CONSTRAINT "prv_consents_signed" CHECK (("channel" = 'paper') = ("signed_on" IS NOT NULL))
);
CREATE INDEX "prv_consents_school_id_student_id_at_idx" ON "prv_consents"("school_id", "student_id", "at");
ALTER TABLE "prv_consents" ADD CONSTRAINT "prv_consents_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prv_consents" ADD CONSTRAINT "prv_consents_notice_id_fkey" FOREIGN KEY ("notice_id") REFERENCES "prv_notices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "prv_requests" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "number" INTEGER NOT NULL,
    "student_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "asked_by" TEXT NOT NULL,
    "identity_check" TEXT NOT NULL,
    "note" TEXT,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ,
    "decision_note" TEXT,
    "done_at" TIMESTAMPTZ,
    "result" JSONB,
    CONSTRAINT "prv_requests_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "prv_requests_kind" CHECK ("kind" IN ('access', 'erasure')),
    CONSTRAINT "prv_requests_status" CHECK ("status" IN ('pending', 'approved', 'declined', 'done')),
    CONSTRAINT "prv_requests_decided" CHECK (("status" = 'pending') = ("decided_at" IS NULL)),
    CONSTRAINT "prv_requests_done" CHECK (("status" = 'done') = ("done_at" IS NOT NULL))
);
CREATE UNIQUE INDEX "prv_requests_school_id_number_key" ON "prv_requests"("school_id", "number");
CREATE INDEX "prv_requests_school_id_status_created_at_idx" ON "prv_requests"("school_id", "status", "created_at");
-- One open request of a kind per child.
CREATE UNIQUE INDEX "prv_requests_open_key" ON "prv_requests"("school_id", "student_id", "kind") WHERE "status" IN ('pending', 'approved');
ALTER TABLE "prv_requests" ADD CONSTRAINT "prv_requests_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "prv_notices" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "prv_notices" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "prv_consents" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "prv_consents" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "prv_requests" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "prv_requests" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
-- Evidence: the app can add to these but never change or remove it.
REVOKE UPDATE, DELETE ON "prv_notices", "prv_consents" FROM usms_app;
REVOKE DELETE ON "prv_requests" FROM usms_app;
