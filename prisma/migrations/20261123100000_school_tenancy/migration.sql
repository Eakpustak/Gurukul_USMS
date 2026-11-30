-- Many schools, one deployment (ADR-020): every school-owned table gets school_id,
-- existing data moves into one "default" school, and row-level security isolates schools
-- for the request role usms_app.

-- 1. Schools ------------------------------------------------------------------------------
CREATE TYPE "SchoolStatus" AS ENUM ('active', 'suspended');

CREATE TABLE "schools" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" "SchoolStatus" NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "schools_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "schools_slug_check" CHECK ("slug" ~ '^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$')
);
CREATE UNIQUE INDEX "schools_slug_key" ON "schools"("slug");

-- The request's school, or NULL when none is set (then RLS matches no rows: fail closed).
CREATE FUNCTION app_school_id() RETURNS uuid
  LANGUAGE sql STABLE PARALLEL SAFE
  AS $$ SELECT nullif(current_setting('app.school_id', true), '')::uuid $$;

-- An installation that already has data becomes the "default" school.
INSERT INTO "schools" ("id", "slug", "name", "updated_at")
SELECT gen_random_uuid(), 'default', coalesce((SELECT "name" FROM "school_profile" LIMIT 1), 'My School'), now()
WHERE EXISTS (SELECT 1 FROM "users") OR EXISTS (SELECT 1 FROM "school_profile")
   OR EXISTS (SELECT 1 FROM "module_state");

-- 2. Drop single-school keys ---------------------------------------------------------------
ALTER TABLE "feature_flag" DROP CONSTRAINT "feature_flag_module_key_fkey";
ALTER TABLE "feature_flag" DROP CONSTRAINT "feature_flag_pkey";
ALTER TABLE "module_state" DROP CONSTRAINT "module_state_pkey";
ALTER TABLE "number_series" DROP CONSTRAINT "number_series_pkey";
ALTER TABLE "number_counters" DROP CONSTRAINT "number_counters_pkey";
DROP INDEX "academic_years_label_key";
DROP INDEX "academic_years_one_current";
DROP INDEX "academic_years_start_date_idx";
DROP INDEX "audit_log_at_idx";
DROP INDEX "data_jobs_idempotency_key_key";
DROP INDEX "feature_flag_module_key_idx";
DROP INDEX "roles_key_key";
DROP INDEX "school_profile_singleton_key";
DROP INDEX "staff_employee_code_key";
DROP INDEX "students_admission_no_key";
DROP INDEX "students_apaar_id_key";
DROP INDEX "students_udise_pen_key";
DROP INDEX "subjects_code_key";
DROP INDEX "subjects_name_lower_key";
DROP INDEX "users_email_key";
DROP INDEX "users_phone_key";
ALTER TABLE "school_profile" DROP COLUMN "singleton";

-- 3. school_id everywhere, backfilled -------------------------------------------------------
ALTER TABLE "audit_log" DISABLE TRIGGER "audit_log_no_update_delete";
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['classes', 'sections', 'subjects', 'class_subjects', 'users', 'sessions', 'audit_log', 'files', 'module_state', 'feature_flag', 'event_outbox', 'school_profile', 'academic_years', 'number_series', 'number_counters', 'terms', 'holidays', 'roles', 'role_permissions', 'user_roles', 'staff', 'staff_assignments', 'data_jobs', 'students', 'guardians', 'student_guardians', 'enrollments', 'student_documents', 'student_corrections'] LOOP
    EXECUTE format('ALTER TABLE %I ADD COLUMN "school_id" UUID', t);
    EXECUTE format('UPDATE %I SET "school_id" = (SELECT "id" FROM "schools" WHERE "slug" = %L)', t, 'default');
    EXECUTE format('ALTER TABLE %I ALTER COLUMN "school_id" SET NOT NULL, ALTER COLUMN "school_id" SET DEFAULT app_school_id()', t);
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE', t, t || '_school_id_fkey');
  END LOOP;
END $$;
ALTER TABLE "audit_log" ENABLE TRIGGER "audit_log_no_update_delete";

-- 4. Per-school keys ----------------------------------------------------------------------
ALTER TABLE "module_state" ADD CONSTRAINT "module_state_pkey" PRIMARY KEY ("school_id", "key");
ALTER TABLE "feature_flag" ADD CONSTRAINT "feature_flag_pkey" PRIMARY KEY ("school_id", "key");
ALTER TABLE "number_series" ADD CONSTRAINT "number_series_pkey" PRIMARY KEY ("school_id", "key");
ALTER TABLE "number_counters" ADD CONSTRAINT "number_counters_pkey" PRIMARY KEY ("school_id", "series_key", "period");
ALTER TABLE "feature_flag" ADD CONSTRAINT "feature_flag_school_id_module_key_fkey" FOREIGN KEY ("school_id", "module_key") REFERENCES "module_state"("school_id", "key") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE UNIQUE INDEX "academic_years_school_id_label_key" ON "academic_years"("school_id", "label");
CREATE UNIQUE INDEX "data_jobs_school_id_idempotency_key_key" ON "data_jobs"("school_id", "idempotency_key");
CREATE UNIQUE INDEX "roles_school_id_key_key" ON "roles"("school_id", "key");
CREATE UNIQUE INDEX "school_profile_school_id_key" ON "school_profile"("school_id");
CREATE UNIQUE INDEX "staff_school_id_employee_code_key" ON "staff"("school_id", "employee_code");
CREATE UNIQUE INDEX "students_school_id_admission_no_key" ON "students"("school_id", "admission_no");
CREATE UNIQUE INDEX "students_school_id_apaar_id_key" ON "students"("school_id", "apaar_id");
CREATE UNIQUE INDEX "students_school_id_udise_pen_key" ON "students"("school_id", "udise_pen");
CREATE UNIQUE INDEX "subjects_school_id_code_key" ON "subjects"("school_id", "code");
CREATE UNIQUE INDEX "users_school_id_email_key" ON "users"("school_id", "email");
CREATE UNIQUE INDEX "users_school_id_phone_key" ON "users"("school_id", "phone");
CREATE INDEX "academic_years_school_id_start_date_idx" ON "academic_years"("school_id", "start_date");
CREATE INDEX "audit_log_school_id_at_idx" ON "audit_log"("school_id", "at" DESC);
CREATE INDEX "event_outbox_school_id_idx" ON "event_outbox"("school_id");
CREATE INDEX "feature_flag_school_id_module_key_idx" ON "feature_flag"("school_id", "module_key");
-- One current year per school; subject names unique per school, ignoring case.
CREATE UNIQUE INDEX "academic_years_one_current" ON "academic_years" ("school_id") WHERE "is_current";
CREATE UNIQUE INDEX "subjects_name_lower_key" ON "subjects" ("school_id", lower("name"));

-- 5. Row-level security --------------------------------------------------------------------
-- Not FORCEd: the owner (migrations, boot sync, outbox dispatcher) works across schools.
-- Request code runs as usms_app, which owns nothing, so these policies always apply to it.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['classes', 'sections', 'subjects', 'class_subjects', 'users', 'sessions', 'audit_log', 'files', 'module_state', 'feature_flag', 'event_outbox', 'school_profile', 'academic_years', 'number_series', 'number_counters', 'terms', 'holidays', 'roles', 'role_permissions', 'user_roles', 'staff', 'staff_assignments', 'data_jobs', 'students', 'guardians', 'student_guardians', 'enrollments', 'student_documents', 'student_corrections'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY "school_isolation" ON %I USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id())', t);
  END LOOP;
END $$;

-- 6. Request role ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'usms_app') THEN
    CREATE ROLE usms_app NOLOGIN;
  END IF;
  IF NOT pg_has_role(current_user, 'usms_app', 'MEMBER') THEN
    EXECUTE format('GRANT usms_app TO %I', current_user);
  END IF;
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO usms_app', current_schema());
  EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA %I TO usms_app', current_schema());
  EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO usms_app', current_schema());
END $$;
-- Append-only audit and read-only platform tables for request code.
REVOKE UPDATE, DELETE ON "audit_log" FROM usms_app;
REVOKE INSERT, UPDATE, DELETE ON "schools", "permissions" FROM usms_app;
-- Guarded: Prisma's shadow database (migrate dev) has no _prisma_migrations table.
DO $$ BEGIN
  IF to_regclass('_prisma_migrations') IS NOT NULL THEN
    REVOKE ALL ON "_prisma_migrations" FROM usms_app;
  END IF;
END $$;
