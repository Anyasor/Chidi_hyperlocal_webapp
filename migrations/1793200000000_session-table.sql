-- LocalPros · PostgreSQL-backed Express sessions
-- ---------------------------------------------------------------------------
-- The `session` table used by connect-pg-simple. The app also ensures this
-- table exists at boot (lib/sessionTable.js), but keeping it as a migration
-- means a database provisioned with `npm run migrate:up` is complete without
-- relying on runtime table creation.
--
-- Idempotent: safe to run against a database that already has the table.

-- Up Migration

CREATE TABLE IF NOT EXISTS "session" (
  "sid" varchar NOT NULL COLLATE "default",
  "sess" json NOT NULL,
  "expire" timestamp(6) NOT NULL
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conrelid = '"session"'::regclass
       AND contype = 'p'
  ) THEN
    ALTER TABLE "session"
      ADD CONSTRAINT "session_pkey" PRIMARY KEY ("sid") NOT DEFERRABLE INITIALLY IMMEDIATE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "IDX_session_expire" ON "session" ("expire");

-- Down Migration

-- The table may predate this migration (connect-pg-simple created it), so a
-- rollback intentionally leaves sessions in place rather than logging everyone
-- out. Drop it manually if you really want to remove it.
