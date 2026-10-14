-- ============================================================================
-- 004_pg_session_table.sql
-- Session store for connect-pg-simple (Express sessions).
--
-- connect-pg-simple can create this automatically (createTableIfMissing: true),
-- but we keep it here so a fresh database can be provisioned from SQL alone.
-- Idempotent — safe to re-run.
-- ============================================================================

CREATE TABLE IF NOT EXISTS "session" (
  "sid" varchar NOT NULL COLLATE "default",
  "sess" json NOT NULL,
  "expire" timestamp(6) NOT NULL,
  CONSTRAINT "session_pkey" PRIMARY KEY ("sid") NOT DEFERRABLE INITIALLY IMMEDIATE
);

CREATE INDEX IF NOT EXISTS "IDX_session_expire" ON "session" ("expire");
