-- Push notifications to the Android app (ADR-030 (8), core.notifications).

-- A phone that may be told things: one per app sign-in. It only counts while that sign-in lives.
CREATE TABLE "push_devices" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "user_id" UUID NOT NULL,
    "family_id" UUID NOT NULL,
    "token" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "push_devices_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "push_devices_token_len" CHECK (char_length("token") BETWEEN 20 AND 4096)
);
CREATE UNIQUE INDEX "push_devices_token_key" ON "push_devices"("token");
CREATE UNIQUE INDEX "push_devices_family_id_key" ON "push_devices"("family_id");
CREATE INDEX "push_devices_user_id_idx" ON "push_devices"("user_id");
CREATE INDEX "push_devices_school_id_idx" ON "push_devices"("school_id");
ALTER TABLE "push_devices" ADD CONSTRAINT "push_devices_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "push_devices" ADD CONSTRAINT "push_devices_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- What is still to be sent. Written with the notification, deleted once sent or given up.
CREATE TABLE "push_messages" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "notification_id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "push_messages_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "push_messages_next_at_idx" ON "push_messages"("next_at");
CREATE INDEX "push_messages_notification_id_idx" ON "push_messages"("notification_id");
CREATE INDEX "push_messages_device_id_idx" ON "push_messages"("device_id");
CREATE INDEX "push_messages_school_id_idx" ON "push_messages"("school_id");
ALTER TABLE "push_messages" ADD CONSTRAINT "push_messages_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "push_messages" ADD CONSTRAINT "push_messages_notification_id_fkey" FOREIGN KEY ("notification_id") REFERENCES "notifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "push_messages" ADD CONSTRAINT "push_messages_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "push_devices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- School isolation (ADR-020).
ALTER TABLE "push_devices" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "push_devices" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "push_messages" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "push_messages" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());

-- Firebase's key, beside email, SMS and Google in the console.
ALTER TABLE "platform_services" DROP CONSTRAINT "platform_services_kind";
ALTER TABLE "platform_services" ADD CONSTRAINT "platform_services_kind" CHECK ("kind" IN ('email', 'sms', 'google', 'push'));
-- One app for every school, so one Firebase project: never a school's own.
ALTER TABLE "platform_services" ADD CONSTRAINT "platform_services_push_default" CHECK ("kind" <> 'push' OR "school_id" IS NULL);
