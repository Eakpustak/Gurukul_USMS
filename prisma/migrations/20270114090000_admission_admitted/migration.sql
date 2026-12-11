-- Admissions slice 3: an offered application becomes a student (admissions.md §13 (12)–(16)).
-- student_id has no foreign key: students is another module's table (MODULES.md §5).
ALTER TABLE "adm_applications" ADD COLUMN "student_id" UUID;
ALTER TABLE "adm_applications" DROP CONSTRAINT "adm_applications_stage";
ALTER TABLE "adm_applications" ADD CONSTRAINT "adm_applications_stage" CHECK ("stage" IN ('enquiry', 'applied', 'test', 'offered', 'admitted', 'waitlisted', 'rejected', 'withdrawn'));
ALTER TABLE "adm_applications" ADD CONSTRAINT "adm_applications_admitted" CHECK (("stage" = 'admitted') = ("student_id" IS NOT NULL));
CREATE UNIQUE INDEX "adm_applications_student_id_key" ON "adm_applications"("student_id");
