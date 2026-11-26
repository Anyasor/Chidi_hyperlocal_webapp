-- Up Migration
-- A provider may remove a finished job from their own dashboard. The job row
-- itself stays intact for the customer's history, quotes and payments.
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS provider_deleted_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_jobs_provider_hidden
  ON jobs (provider_id, provider_deleted_at)
  WHERE provider_deleted_at IS NOT NULL;

-- Down Migration
DROP INDEX IF EXISTS idx_jobs_provider_hidden;
ALTER TABLE jobs DROP COLUMN IF EXISTS provider_deleted_at;
