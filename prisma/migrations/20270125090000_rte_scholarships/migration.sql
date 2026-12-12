-- RTE slice 4: scholarship schemes and each student's scholarship per year (rte.md §5, §13 (19)–(25)).
CREATE TABLE "rte_schemes" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "name" TEXT NOT NULL,
    "giver" TEXT NOT NULL,
    "amount_paise" INTEGER,
    "apply_by" DATE,
    "pays_to" TEXT NOT NULL DEFAULT 'parent',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "rte_schemes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "rte_schemes_name" CHECK (char_length("name") BETWEEN 2 AND 80),
    CONSTRAINT "rte_schemes_giver" CHECK ("giver" IN ('state', 'central', 'trust', 'other')),
    CONSTRAINT "rte_schemes_pays_to" CHECK ("pays_to" IN ('parent', 'school')),
    CONSTRAINT "rte_schemes_amount" CHECK ("amount_paise" IS NULL OR "amount_paise" BETWEEN 1 AND 100000000)
);
CREATE UNIQUE INDEX "rte_schemes_name_key" ON "rte_schemes"("school_id", lower("name"));
ALTER TABLE "rte_schemes" ADD CONSTRAINT "rte_schemes_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "rte_scholarships" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "scheme_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "year_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'applied',
    "application_no" TEXT,
    "applied_on" DATE NOT NULL,
    "verified_on" DATE,
    "sanctioned_paise" INTEGER,
    "sanctioned_on" DATE,
    "received_paise" INTEGER,
    "received_on" DATE,
    "received_ref" TEXT,
    "paid_to" TEXT,
    "reason" TEXT,
    "note" TEXT,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "rte_scholarships_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "rte_scholarships_status" CHECK ("status" IN ('applied', 'verified', 'sanctioned', 'received', 'rejected', 'withdrawn')),
    CONSTRAINT "rte_scholarships_sanctioned" CHECK (("sanctioned_paise" IS NULL) = ("sanctioned_on" IS NULL) AND ("sanctioned_paise" IS NULL OR "sanctioned_paise" BETWEEN 1 AND 100000000)),
    CONSTRAINT "rte_scholarships_received" CHECK (("status" = 'received') = ("received_on" IS NOT NULL) AND ("received_on" IS NULL) = ("received_paise" IS NULL) AND ("received_on" IS NULL) = ("paid_to" IS NULL) AND ("received_paise" IS NULL OR "received_paise" BETWEEN 1 AND 100000000)),
    CONSTRAINT "rte_scholarships_paid_to" CHECK ("paid_to" IS NULL OR "paid_to" IN ('parent', 'school')),
    CONSTRAINT "rte_scholarships_needs_sanction" CHECK ("status" NOT IN ('sanctioned', 'received') OR "sanctioned_on" IS NOT NULL),
    CONSTRAINT "rte_scholarships_reason" CHECK (("status" IN ('rejected', 'withdrawn')) = ("reason" IS NOT NULL))
);
-- One live scholarship per scheme, student and year (rejected / withdrawn ones may be tried again).
CREATE UNIQUE INDEX "rte_scholarships_one_live" ON "rte_scholarships"("school_id", "scheme_id", "student_id", "year_id") WHERE "status" NOT IN ('rejected', 'withdrawn');
CREATE INDEX "rte_scholarships_year_idx" ON "rte_scholarships"("school_id", "year_id", "status");
CREATE INDEX "rte_scholarships_student_idx" ON "rte_scholarships"("school_id", "student_id");
ALTER TABLE "rte_scholarships" ADD CONSTRAINT "rte_scholarships_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "rte_scholarships" ADD CONSTRAINT "rte_scholarships_scheme_id_fkey" FOREIGN KEY ("scheme_id") REFERENCES "rte_schemes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Schemes are switched off, scholarships end as rejected / withdrawn: never deleted (rte.md §5).
REVOKE DELETE ON "rte_schemes", "rte_scholarships" FROM usms_app;

ALTER TABLE "rte_schemes" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "rte_schemes" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "rte_scholarships" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "rte_scholarships" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
