/*
 * LocalPros · node-pg-migrate configuration
 * ---------------------------------------------------------------------------
 * Connection is derived from the SAME environment variables the application
 * uses (config/db.js), so migrations always target the database the app reads:
 *
 *   DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD
 *
 * Used by the npm scripts (see package.json):
 *   npm run migrate:up      -- apply all pending migrations
 *   npm run migrate:down    -- roll back the most recent migration
 *   npm run migrate:create -- scaffold a new .sql migration
 *
 * Run with `--envPath .env` so a local .env is loaded first (dotenv does not
 * override variables that are already set, so explicit env wins).
 *
 * NOTE: migration files live in ./migrations and are written in SQL so they
 * are independent of the package's ESM ("type": "module") setting.
 */
module.exports = {
  "migrations-dir": "migrations",
  "migrations-table": "pgmigrations",
  host: process.env.DB_HOST || "localhost",
  port: process.env.DB_PORT ? Number(process.env.DB_PORT) : 5432,
  database: process.env.DB_NAME || "localpros",
  user: process.env.DB_USER || "postgres",
  password: process.env.DB_PASSWORD,
};
