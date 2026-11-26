-- LocalPros · provider lead declines
-- ---------------------------------------------------------------------------
-- Remembers that a provider declined a specific lead so it never re-appears in
-- that provider's nearby-lead feed.
--
-- This is deliberately separate from `jobs.status`: declining a lead does NOT
-- change the job for the customer. The job stays `pending` and remains visible
-- to every other eligible provider.

-- Up Migration

CREATE TABLE job_declines (
  job_id      INT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  provider_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (job_id, provider_id)
);

CREATE INDEX idx_job_declines_provider ON job_declines (provider_id);

-- Down Migration

DROP INDEX IF EXISTS idx_job_declines_provider;
DROP TABLE IF EXISTS job_declines;
