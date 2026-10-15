-- LocalPros · job status timeline + provider quotes
-- ---------------------------------------------------------------------------
-- Introduces the two tables the booking flow builds on:
--   * job_status_events — append-only audit of every status transition
--   * quotes            — a provider's offer on a job (money in integer kobo)
--
-- Both are created with an explicit down migration. The migration is applied
-- inside node-pg-migrate's single transaction.

-- Up Migration

-- --------------------------------------------------------------- timeline
-- Append-only: rows are never updated or deleted by the application.
CREATE TABLE job_status_events (
  id            BIGSERIAL PRIMARY KEY,
  job_id        INT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  from_status   job_status,
  to_status     job_status NOT NULL,
  actor_user_id INT REFERENCES users(id) ON DELETE SET NULL,
  actor_role    user_role,
  note          TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_job_status_events_job
  ON job_status_events (job_id, created_at);

-- ------------------------------------------------------------------ quotes
CREATE TYPE quote_status AS ENUM (
  'pending',
  'accepted',
  'rejected',
  'withdrawn',
  'expired'
);

CREATE TABLE quotes (
  id          BIGSERIAL PRIMARY KEY,
  job_id      INT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  provider_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount_kobo BIGINT NOT NULL,
  message     VARCHAR(500),
  eta_minutes INT,
  expires_at  TIMESTAMPTZ,
  status      quote_status NOT NULL DEFAULT 'pending',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT quotes_amount_kobo_positive CHECK (amount_kobo > 0),
  CONSTRAINT quotes_amount_kobo_max      CHECK (amount_kobo <= 10000000000),
  CONSTRAINT quotes_message_length       CHECK (message IS NULL OR char_length(message) <= 500),
  CONSTRAINT quotes_eta_positive         CHECK (eta_minutes IS NULL OR eta_minutes > 0)
);

CREATE INDEX idx_quotes_job      ON quotes (job_id, created_at);
CREATE INDEX idx_quotes_provider ON quotes (provider_id);

-- Supports the expiry sweep in services/expiry.js — only 'pending' rows expire.
CREATE INDEX idx_quotes_pending_expiry
  ON quotes (expires_at)
  WHERE status = 'pending';

-- At most ONE active (pending) quote per (job, provider).
CREATE UNIQUE INDEX uq_quotes_active_per_provider
  ON quotes (job_id, provider_id)
  WHERE status = 'pending';

-- --------------------------------------------------------------- backfill
-- One synthetic "created" event for every job that already exists, so no
-- timeline starts empty. Idempotent via the NOT EXISTS guard.
INSERT INTO job_status_events
  (job_id, from_status, to_status, actor_user_id, actor_role, note, created_at)
SELECT
  j.id,
  NULL,
  'pending'::job_status,
  j.customer_id,
  'customer'::user_role,
  'Backfilled: job created',
  j.created_at
FROM jobs j
WHERE NOT EXISTS (
  SELECT 1 FROM job_status_events e WHERE e.job_id = j.id
);

-- Down Migration
DROP TABLE IF EXISTS quotes;
DROP TYPE IF EXISTS quote_status;
DROP TABLE IF EXISTS job_status_events;
