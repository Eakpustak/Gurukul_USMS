
-- CreateTable
CREATE TABLE "number_series" (
    "key" TEXT NOT NULL,
    "pattern" TEXT NOT NULL,
    "reset" TEXT NOT NULL DEFAULT 'never',
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "number_series_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "number_counters" (
    "series_key" TEXT NOT NULL,
    "period" TEXT NOT NULL DEFAULT '',
    "last_value" INTEGER NOT NULL,

    CONSTRAINT "number_counters_pkey" PRIMARY KEY ("series_key","period")
);

ALTER TABLE "number_series" ADD CONSTRAINT "number_series_reset_check" CHECK ("reset" IN ('never', 'yearly'));
ALTER TABLE "number_counters" ADD CONSTRAINT "number_counters_last_value_check" CHECK ("last_value" >= 0);
