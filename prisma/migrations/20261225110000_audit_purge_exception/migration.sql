-- audit_log stays append-only, with one exception: erasing a deleted school (ADR-025). The purge
-- sets app.purge_school for its own transaction; only rows of that school may then be deleted.
-- Request code can't use it: role usms_app has no DELETE on audit_log at all.
CREATE OR REPLACE FUNCTION audit_log_block_mutation() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND current_setting('app.purge_school', true) IS NOT NULL
     AND current_setting('app.purge_school', true) <> ''
     AND OLD.school_id::text = current_setting('app.purge_school', true) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'audit_log is append-only (% blocked)', TG_OP USING ERRCODE = '42501';
END;
$$ LANGUAGE plpgsql;
