
-- CreateTable
CREATE TABLE "staff" (
    "id" UUID NOT NULL,
    "employee_code" TEXT NOT NULL,
    "first_name" TEXT NOT NULL,
    "middle_name" TEXT,
    "last_name" TEXT,
    "gender" TEXT NOT NULL,
    "dob" DATE,
    "phone" TEXT,
    "email" TEXT,
    "designation" TEXT NOT NULL,
    "department" TEXT,
    "qualification" TEXT,
    "address" TEXT,
    "joined_on" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "left_on" DATE,
    "user_id" UUID,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "staff_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_assignments" (
    "id" UUID NOT NULL,
    "staff_id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'class_teacher',
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "staff_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "staff_employee_code_key" ON "staff"("employee_code");

-- CreateIndex
CREATE UNIQUE INDEX "staff_user_id_key" ON "staff"("user_id");

-- CreateIndex
CREATE INDEX "staff_status_idx" ON "staff"("status");

-- CreateIndex
CREATE INDEX "staff_first_name_last_name_idx" ON "staff"("first_name", "last_name");

-- CreateIndex
CREATE INDEX "staff_assignments_staff_id_idx" ON "staff_assignments"("staff_id");

-- CreateIndex
CREATE INDEX "staff_assignments_section_id_idx" ON "staff_assignments"("section_id");

-- AddForeignKey
ALTER TABLE "staff" ADD CONSTRAINT "staff_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_assignments" ADD CONSTRAINT "staff_assignments_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_assignments" ADD CONSTRAINT "staff_assignments_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "sections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "staff" ADD CONSTRAINT "staff_gender_check" CHECK ("gender" IN ('male', 'female', 'other'));
ALTER TABLE "staff" ADD CONSTRAINT "staff_status_check" CHECK ("status" IN ('active', 'left'));
ALTER TABLE "staff_assignments" ADD CONSTRAINT "staff_assignments_role_check" CHECK ("role" IN ('class_teacher'));
-- One class teacher per section.
CREATE UNIQUE INDEX "staff_assignments_one_class_teacher" ON "staff_assignments" ("section_id") WHERE "role" = 'class_teacher';
