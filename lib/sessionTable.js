/**
 * LocalPros · lib/sessionTable.js
 * ---------------------------------------------------------------------------
 * Ensure the connect-pg-simple "session" table exists before the app starts
 * serving traffic.
 *
 * Why this exists
 * ---------------
 * connect-pg-simple can create the table itself (`createTableIfMissing: true`),
 * but it does so lazily on the first session read/write and caches the promise.
 * If that first attempt hits a transient database timeout, the REJECTED promise
 * is cached for the life of the process — every later request that touches a
 * session then fails with 500 ("Something went wrong") until the server is
 * restarted.
 *
 * Creating the table up front (and disabling the lazy path) removes that
 * poisoning risk: a later database blip is retried per request by the pool
 * instead of being remembered forever.
 *
 * DDL matches connect-pg-simple's table.sql and
 * docs/sql/migrations/004_pg_session_table.sql, and is idempotent.
 */

const CREATE_TABLE = `
  CREATE TABLE IF NOT EXISTS "session" (
    "sid" varchar NOT NULL COLLATE "default",
    "sess" json NOT NULL,
    "expire" timestamp(6) NOT NULL
  );
`;

const ADD_PRIMARY_KEY = `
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
`;

const CREATE_EXPIRE_INDEX = `
  CREATE INDEX IF NOT EXISTS "IDX_session_expire" ON "session" ("expire");
`;

/**
 * Create the session table/constraints if they are missing.
 * @param {{ query: (sql: string) => Promise<unknown> }} client pg Pool or client
 * @returns {Promise<void>}
 */
export async function ensureSessionTable(client) {
  await client.query(CREATE_TABLE);
  await client.query(ADD_PRIMARY_KEY);
  await client.query(CREATE_EXPIRE_INDEX);
}
