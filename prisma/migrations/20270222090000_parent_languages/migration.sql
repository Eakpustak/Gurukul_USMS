-- Parent app languages besides English, switched on per school in the platform console (I18N.md).
ALTER TABLE "schools"
  ADD COLUMN "parent_languages" TEXT[] NOT NULL DEFAULT '{}',
  ADD CONSTRAINT "schools_parent_languages" CHECK ("parent_languages" <@ ARRAY['hi', 'or']);
