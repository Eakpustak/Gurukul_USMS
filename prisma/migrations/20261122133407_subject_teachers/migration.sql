
-- AlterTable
ALTER TABLE "staff_assignments" ADD COLUMN     "subject_id" UUID;

-- AddForeignKey
ALTER TABLE "staff_assignments" ADD CONSTRAINT "staff_assignments_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Roles and their shape.
ALTER TABLE "staff_assignments" DROP CONSTRAINT "staff_assignments_role_check";
ALTER TABLE "staff_assignments" ADD CONSTRAINT "staff_assignments_role_check" CHECK ("role" IN ('class_teacher', 'subject_teacher'));
ALTER TABLE "staff_assignments" ADD CONSTRAINT "staff_assignments_subject_check" CHECK (("role" = 'subject_teacher') = ("subject_id" IS NOT NULL));
-- One teacher per subject per section.
CREATE UNIQUE INDEX "staff_assignments_one_subject_teacher" ON "staff_assignments" ("section_id", "subject_id") WHERE "role" = 'subject_teacher';
