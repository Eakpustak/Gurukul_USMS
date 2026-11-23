-- communication (docs/modules/communication.md): staff notices with read receipts.

-- CreateEnum
CREATE TYPE "NoticeAudience" AS ENUM ('all', 'roles');

-- CreateEnum
CREATE TYPE "NoticeStatus" AS ENUM ('draft', 'published', 'archived');

-- CreateTable
CREATE TABLE "comm_notices" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "audience" "NoticeAudience" NOT NULL,
    "audience_roles" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" "NoticeStatus" NOT NULL DEFAULT 'draft',
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "expires_on" DATE,
    "published_at" TIMESTAMPTZ,
    "published_by" UUID,
    "archived_at" TIMESTAMPTZ,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "comm_notices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "comm_notice_reads" (
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "notice_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "read_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "comm_notice_reads_pkey" PRIMARY KEY ("notice_id","user_id")
);

-- CreateIndex
CREATE INDEX "comm_notices_school_id_status_published_at_idx" ON "comm_notices"("school_id", "status", "published_at" DESC);

-- CreateIndex
CREATE INDEX "comm_notice_reads_user_id_idx" ON "comm_notice_reads"("user_id");

-- AddForeignKey
ALTER TABLE "comm_notices" ADD CONSTRAINT "comm_notices_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comm_notice_reads" ADD CONSTRAINT "comm_notice_reads_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comm_notice_reads" ADD CONSTRAINT "comm_notice_reads_notice_id_fkey" FOREIGN KEY ("notice_id") REFERENCES "comm_notices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comm_notice_reads" ADD CONSTRAINT "comm_notice_reads_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Bounded text; a roles notice names at least one role; published/archived notices have a publish time.
ALTER TABLE "comm_notices" ADD CONSTRAINT "comm_notices_title_len" CHECK (char_length("title") BETWEEN 1 AND 150);
ALTER TABLE "comm_notices" ADD CONSTRAINT "comm_notices_body_len" CHECK (char_length("body") BETWEEN 1 AND 5000);
ALTER TABLE "comm_notices" ADD CONSTRAINT "comm_notices_roles_present" CHECK ("audience" <> 'roles' OR cardinality("audience_roles") > 0);
ALTER TABLE "comm_notices" ADD CONSTRAINT "comm_notices_published_at" CHECK ("status" = 'draft' OR "published_at" IS NOT NULL);

-- School isolation (ADR-020).
ALTER TABLE "comm_notices" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "comm_notices" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "comm_notice_reads" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "comm_notice_reads" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
