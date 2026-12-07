-- homework: link library resources to a homework (homework.md §13 (15)–(19)).
CREATE TABLE "hw_assignment_resources" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "homework_id" UUID NOT NULL,
    "resource_id" UUID NOT NULL,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "hw_assignment_resources_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "hw_assignment_resources_resource_id_idx" ON "hw_assignment_resources"("resource_id");

CREATE UNIQUE INDEX "hw_assignment_resources_homework_id_resource_id_key" ON "hw_assignment_resources"("homework_id", "resource_id");

ALTER TABLE "hw_assignment_resources" ADD CONSTRAINT "hw_assignment_resources_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "hw_assignment_resources" ADD CONSTRAINT "hw_assignment_resources_homework_id_fkey" FOREIGN KEY ("homework_id") REFERENCES "hw_assignments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "hw_assignment_resources" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "hw_assignment_resources" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
