-- core.notifications: per-user in-app inbox (docs/modules/core-notifications.md).

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "user_id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "link" TEXT,
    "data" JSONB NOT NULL DEFAULT '{}',
    "dedupe_key" TEXT,
    "read_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "notifications_user_id_created_at_idx" ON "notifications"("user_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "notifications_user_id_dedupe_key_key" ON "notifications"("user_id", "dedupe_key");

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Unread badge counts read only unread rows.
CREATE INDEX "notifications_unread_idx" ON "notifications" ("user_id") WHERE "read_at" IS NULL;
-- Short, bounded text; links are in-app paths only.
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_title_len" CHECK (char_length("title") BETWEEN 1 AND 120);
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_body_len" CHECK ("body" IS NULL OR char_length("body") <= 500);
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_link_path" CHECK ("link" IS NULL OR "link" ~ '^/[^/]');

-- School isolation (ADR-020).
ALTER TABLE "notifications" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "notifications" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
