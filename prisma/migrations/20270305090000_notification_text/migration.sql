-- Parent app languages (docs/I18N.md slice 6): the sentence pattern and the values that fill it,
-- so the app can show a parent's notification in their language. title / body keep the English.
ALTER TABLE "notifications" ADD COLUMN "text" JSONB;
