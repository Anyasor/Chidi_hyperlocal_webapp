-- LocalPros · conversations and messages
-- ---------------------------------------------------------------------------
-- One conversation per job (booking). Conversations exist only once a provider
-- is attached. Messages are persisted with read_at for unread tracking.

-- Up Migration

CREATE TABLE conversations (
  id            BIGSERIAL PRIMARY KEY,
  booking_id    INT UNIQUE NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  customer_id   INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider_id   INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_message_at TIMESTAMPTZ
);

CREATE INDEX idx_conversations_customer ON conversations (customer_id);
CREATE INDEX idx_conversations_provider ON conversations (provider_id);
CREATE INDEX idx_conversations_lastmsg ON conversations (last_message_at DESC NULLS LAST);

CREATE TABLE messages (
  id              BIGSERIAL PRIMARY KEY,
  conversation_id INT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id       INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body            TEXT NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  read_at         TIMESTAMPTZ,
  CONSTRAINT messages_body_length CHECK (char_length(body) > 0 AND char_length(body) <= 5000)
);

CREATE INDEX idx_messages_conversation_created ON messages (conversation_id, created_at);
CREATE INDEX idx_messages_sender ON messages (sender_id);
CREATE INDEX idx_messages_unread_partial ON messages (conversation_id) WHERE read_at IS NULL;

-- Backfill: create conversations for existing jobs that already have provider attached
INSERT INTO conversations (booking_id, customer_id, provider_id, created_at)
SELECT j.id, j.customer_id, j.provider_id, j.created_at
FROM jobs j
WHERE j.provider_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM conversations c WHERE c.booking_id = j.id
  );

-- Down Migration

DROP INDEX IF EXISTS idx_messages_unread_partial;
DROP INDEX IF EXISTS idx_messages_sender;
DROP INDEX IF EXISTS idx_messages_conversation_created;
DROP INDEX IF EXISTS idx_conversations_lastmsg;
DROP INDEX IF EXISTS idx_conversations_provider;
DROP INDEX IF EXISTS idx_conversations_customer;
DROP TABLE IF EXISTS messages;
DROP TABLE IF EXISTS conversations;