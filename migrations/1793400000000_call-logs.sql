-- LocalPros · call logs
-- ---------------------------------------------------------------------------
-- Append-only audit of in-app voice/video call state changes. The signaling
-- layer writes one row per state: initiated, accepted, declined, missed
-- (unavailable), and completed.

-- Up Migration

CREATE TABLE IF NOT EXISTS call_logs (
  id          BIGSERIAL PRIMARY KEY,
  booking_id  INT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  caller_id   INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  receiver_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  call_type   TEXT NOT NULL CHECK (call_type IN ('voice', 'video')),
  status      TEXT NOT NULL CHECK (
    status IN ('initiated', 'accepted', 'declined', 'missed', 'completed')
  ),
  started_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at    TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_call_logs_booking
  ON call_logs (booking_id, id DESC);

CREATE INDEX IF NOT EXISTS idx_call_logs_participants
  ON call_logs (caller_id, receiver_id, id DESC);

CREATE INDEX IF NOT EXISTS idx_call_logs_live
  ON call_logs (booking_id, status)
  WHERE status IN ('initiated', 'accepted');

-- Down Migration

DROP INDEX IF EXISTS idx_call_logs_live;
DROP INDEX IF EXISTS idx_call_logs_participants;
DROP INDEX IF EXISTS idx_call_logs_booking;
DROP TABLE IF EXISTS call_logs;
