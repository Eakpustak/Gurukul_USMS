-- RTE slice 2: RTE seats per entry class and RTE applications (rte.md §13 (3)).
ALTER TABLE "adm_class_plans" ADD COLUMN "rte_seats" INTEGER;
ALTER TABLE "adm_class_plans" ADD CONSTRAINT "adm_class_plans_rte_seats" CHECK (
  "rte_seats" IS NULL OR ("rte_seats" BETWEEN 0 AND 2000 AND ("seats" IS NULL OR "rte_seats" <= "seats"))
);
ALTER TABLE "adm_applications" ADD COLUMN "rte" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "adm_applications" ADD COLUMN "rte_ref" TEXT;
ALTER TABLE "adm_applications" ADD COLUMN "rte_allotted_on" DATE;
-- Allotment details only on an RTE application.
ALTER TABLE "adm_applications" ADD CONSTRAINT "adm_applications_rte" CHECK (
  "rte" OR ("rte_ref" IS NULL AND "rte_allotted_on" IS NULL)
);
