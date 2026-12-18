-- Reports (reports.md §5, §13): each person's saved reports.

-- CreateTable
CREATE TABLE "rep_saved" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "user_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "filters" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rep_saved_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "rep_saved_school_id_user_id_idx" ON "rep_saved"("school_id", "user_id");

-- AddForeignKey
ALTER TABLE "rep_saved" ADD CONSTRAINT "rep_saved_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "rep_saved" ADD CONSTRAINT "rep_saved_fields" CHECK (
  char_length("name") BETWEEN 2 AND 60 AND "kind" IN ('income-expense')
);
CREATE UNIQUE INDEX "rep_saved_user_name_key" ON "rep_saved" ("school_id", "user_id", lower("name"));
ALTER TABLE "rep_saved" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "rep_saved" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
