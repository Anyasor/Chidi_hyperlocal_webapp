-- LocalPros · dashboard notifications, account lifecycle, "Book Again" intent
-- ---------------------------------------------------------------------------
-- Adds the tables/columns the customer dashboard needs to stop faking values:
--
--   * notifications               — real source for the header bell badge
--                                   (unread = read_at IS NULL for the user)
--   * users.deactivated_at        — soft-delete marker; a deactivated account
--                                   cannot log in and existing sessions die
--   * jobs.preferred_provider_id  — "Book Again" intent captured by the job
--                                   wizard (nullable; the job still enters the
--                                   normal claim/assign flow)
--
-- No card data is stored anywhere: payment methods are intentionally not part
-- of this migration (see views/customer-dashboard.ejs — "coming soon" state).

-- Up Migration

CREATE TABLE notifications (
  id         SERIAL PRIMARY KEY,
  user_id    INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type       VARCHAR(60) NOT NULL DEFAULT 'system',
  title      VARCHAR(200) NOT NULL,
  body       TEXT,
  link       VARCHAR(500),
  read_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_notifications_user_created ON notifications (user_id, created_at DESC);
-- Partial index for the unread badge count.
CREATE INDEX idx_notifications_unread ON notifications (user_id) WHERE read_at IS NULL;

-- Soft delete: never hard-delete a user. Login + session rehydration reject
-- any row with deactivated_at set.
ALTER TABLE users ADD COLUMN deactivated_at TIMESTAMPTZ;

-- "Book Again" target. Nullable and non-authoritative: the job is still
-- claimed/assigned through the normal flow. ON DELETE SET NULL so removing a
-- provider never destroys the customer's request.
ALTER TABLE jobs ADD COLUMN preferred_provider_id INT REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX idx_jobs_preferred_provider ON jobs (preferred_provider_id);

-- Down Migration

DROP INDEX IF EXISTS idx_jobs_preferred_provider;
ALTER TABLE jobs DROP COLUMN IF EXISTS preferred_provider_id;
ALTER TABLE users DROP COLUMN IF EXISTS deactivated_at;
DROP INDEX IF EXISTS idx_notifications_unread;
DROP INDEX IF EXISTS idx_notifications_user_created;
DROP TABLE IF EXISTS notifications;
