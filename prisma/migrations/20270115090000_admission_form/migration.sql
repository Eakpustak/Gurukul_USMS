-- Admissions slice 4: the public online form (admissions.md §13 (17)–(23)).
ALTER TABLE "adm_applications" ADD COLUMN "consent_text" TEXT, ADD COLUMN "consented_at" TIMESTAMPTZ;
ALTER TABLE "adm_applications" ADD CONSTRAINT "adm_applications_consent" CHECK (("consent_text" IS NULL) = ("consented_at" IS NULL));
ALTER TABLE "adm_applications" ADD CONSTRAINT "adm_applications_online_consent" CHECK ("source" <> 'online' OR "consent_text" IS NOT NULL);

-- CreateTable
CREATE TABLE "adm_settings" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "form_enabled" BOOLEAN NOT NULL DEFAULT false,
    "form_year_id" UUID,
    "intro" TEXT,
    "consent_text" TEXT,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "adm_settings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "adm_settings_form_year" CHECK (NOT "form_enabled" OR "form_year_id" IS NOT NULL)
);
CREATE UNIQUE INDEX "adm_settings_school_id_key" ON "adm_settings"("school_id");
ALTER TABLE "adm_settings" ADD CONSTRAINT "adm_settings_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "adm_settings" ADD CONSTRAINT "adm_settings_form_year_id_fkey" FOREIGN KEY ("form_year_id") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE "adm_form_codes" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "phone" TEXT NOT NULL,
    "code_hash" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "used_at" TIMESTAMPTZ,
    "ip" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "adm_form_codes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "adm_form_codes_phone" CHECK ("phone" ~ '^[6-9][0-9]{9}$')
);
CREATE INDEX "adm_form_codes_school_id_phone_created_at_idx" ON "adm_form_codes"("school_id", "phone", "created_at");
CREATE INDEX "adm_form_codes_school_id_ip_created_at_idx" ON "adm_form_codes"("school_id", "ip", "created_at");
ALTER TABLE "adm_form_codes" ADD CONSTRAINT "adm_form_codes_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Row-level security (ADR-020)
ALTER TABLE "adm_settings" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "adm_settings" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "adm_form_codes" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "adm_form_codes" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
