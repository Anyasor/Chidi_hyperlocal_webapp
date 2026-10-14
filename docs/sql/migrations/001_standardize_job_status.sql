-- LocalPros · migrations/001_standardize_job_status.sql
-- Safe migration: standardize the job-status enum so the database vocabulary
-- matches the UI ("Canceled", single-L) instead of the old "cancelled".
--
-- ALTER TYPE ... RENAME VALUE rewrites the enum internally and updates every
-- existing row in-place, so no data rewrite is needed. The DO block makes it
-- idempotent: running it twice (or on a DB that never had "cancelled") is a no-op.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_type t WHERE t.typname = 'job_status'
  ) AND EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'job_status' AND e.enumlabel = 'cancelled'
  ) THEN
    ALTER TYPE job_status RENAME VALUE 'cancelled' TO 'canceled';
    RAISE NOTICE 'normalized job_status: cancelled -> canceled';
  ELSE
    RAISE NOTICE 'job_status already uses "canceled" (or enum missing) — nothing to do';
  END IF;
END
$$;