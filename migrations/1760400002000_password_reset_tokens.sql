-- LocalPros · password reset tokens
-- ---------------------------------------------------------------------------
-- Backing store for the "forgot password" flow.
--
--   * Only the SHA-256 hash of the token is ever stored (token_hash); the raw
--     token lives only in the email link the user receives. A database dump
--     therefore cannot be replayed to reset an account.
--   * Tokens are single-use (used_at) and short-lived (expires_at).
--   * request_ip / user_agent are recorded for abuse triage (user_agent is
--     truncated to fit the column).
--
-- Cleanup: services/expiry.js deletes rows older than 7 days (batched,
-- idempotent). Nothing here is updated in place by the app except used_at.

-- Up Migration

CREATE TABLE password_reset_tokens (
  id           BIGSERIAL PRIMARY KEY,
  user_id      INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash   TEXT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at   TIMESTAMPTZ NOT NULL,
  used_at      TIMESTAMPTZ,
  requested_ip TEXT,
  user_agent   VARCHAR(300),
  -- UNIQUE also provides the token_hash lookup index.
  CONSTRAINT password_reset_tokens_token_hash_key UNIQUE (token_hash),
  -- token_hash is a SHA-256 hex digest — always exactly 64 chars.
  CONSTRAINT password_reset_tokens_hash_is_sha256 CHECK (char_length(token_hash) = 64),
  CONSTRAINT password_reset_tokens_expiry_after_creation CHECK (expires_at > created_at)
);

-- Supports "list/expire this user's tokens, newest first" and the per-account
-- request cap (count tokens created in the last hour).
CREATE INDEX idx_password_reset_tokens_user_created
  ON password_reset_tokens (user_id, created_at);

-- Down Migration

DROP TABLE IF EXISTS password_reset_tokens;
