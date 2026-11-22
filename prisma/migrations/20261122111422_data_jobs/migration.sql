
-- CreateTable
CREATE TABLE "data_jobs" (
    "id" UUID NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'import',
    "entity" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "file_type" TEXT NOT NULL,
    "file_sha256" TEXT NOT NULL,
    "template_version" TEXT NOT NULL,
    "on_duplicate" TEXT NOT NULL,
    "rows" JSONB,
    "outcomes" JSONB,
    "issues" JSONB NOT NULL DEFAULT '[]',
    "summary" JSONB NOT NULL,
    "ignored_columns" JSONB NOT NULL DEFAULT '[]',
    "result" JSONB,
    "idempotency_key" TEXT,
    "requested_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "committed_at" TIMESTAMPTZ,

    CONSTRAINT "data_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "data_jobs_idempotency_key_key" ON "data_jobs"("idempotency_key");

-- CreateIndex
CREATE INDEX "data_jobs_kind_created_at_idx" ON "data_jobs"("kind", "created_at");

ALTER TABLE "data_jobs" ADD CONSTRAINT "data_jobs_status_check" CHECK ("status" IN ('validated', 'committing', 'committed', 'cancelled', 'expired', 'failed'));
