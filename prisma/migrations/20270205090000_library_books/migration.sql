-- Library books slice 1 (library-books.md §5): the catalogue of physical books and their copies.

CREATE TABLE "lbk_titles" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "title" TEXT NOT NULL,
    "authors" TEXT,
    "publisher" TEXT,
    "edition" TEXT,
    "year" INTEGER,
    "isbn" TEXT,
    "language" TEXT,
    "subject" TEXT,
    "call_number" TEXT,
    "notes" TEXT,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "lbk_titles_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "lbk_titles_title" CHECK (char_length("title") BETWEEN 1 AND 200),
    CONSTRAINT "lbk_titles_isbn" CHECK ("isbn" IS NULL OR "isbn" ~ '^(\d{9}[\dX]|\d{13})$'),
    CONSTRAINT "lbk_titles_year" CHECK ("year" IS NULL OR "year" >= 1800)
);
CREATE UNIQUE INDEX "lbk_titles_school_id_isbn_key" ON "lbk_titles"("school_id", "isbn");
CREATE INDEX "lbk_titles_school_id_title_idx" ON "lbk_titles"("school_id", "title");
ALTER TABLE "lbk_titles" ADD CONSTRAINT "lbk_titles_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
REVOKE DELETE ON "lbk_titles" FROM usms_app;
ALTER TABLE "lbk_titles" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "lbk_titles" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());

CREATE TABLE "lbk_copies" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "title_id" UUID NOT NULL,
    "accession_no" INTEGER NOT NULL,
    "shelf" TEXT,
    "price_paise" INTEGER,
    "acquired_on" DATE,
    "source" TEXT NOT NULL DEFAULT 'purchase',
    "source_name" TEXT,
    "bill_no" TEXT,
    "status" TEXT NOT NULL DEFAULT 'available',
    "withdrawn_on" DATE,
    "withdrawn_reason" TEXT,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "lbk_copies_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "lbk_copies_accession" CHECK ("accession_no" BETWEEN 1 AND 9999999),
    CONSTRAINT "lbk_copies_price" CHECK ("price_paise" IS NULL OR "price_paise" >= 0),
    CONSTRAINT "lbk_copies_source" CHECK ("source" IN ('purchase', 'donation', 'other')),
    CONSTRAINT "lbk_copies_status" CHECK ("status" IN ('available', 'issued', 'lost', 'withdrawn')),
    CONSTRAINT "lbk_copies_withdrawn" CHECK (
      ("status" = 'withdrawn') = ("withdrawn_on" IS NOT NULL)
      AND ("withdrawn_on" IS NULL) = ("withdrawn_reason" IS NULL)
      AND ("withdrawn_reason" IS NULL OR char_length("withdrawn_reason") BETWEEN 3 AND 200)
    )
);
CREATE UNIQUE INDEX "lbk_copies_school_id_accession_no_key" ON "lbk_copies"("school_id", "accession_no");
CREATE INDEX "lbk_copies_title_id_idx" ON "lbk_copies"("title_id");
ALTER TABLE "lbk_copies" ADD CONSTRAINT "lbk_copies_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "lbk_copies" ADD CONSTRAINT "lbk_copies_title_id_fkey" FOREIGN KEY ("title_id") REFERENCES "lbk_titles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
REVOKE DELETE ON "lbk_copies" FROM usms_app;
ALTER TABLE "lbk_copies" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "lbk_copies" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
