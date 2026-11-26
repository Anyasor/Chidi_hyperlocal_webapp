/*
 * LocalPros · node-pg-migrate configuration
 * ---------------------------------------------------------------------------
 * Uses DATABASE_URL when Render injects it, and falls back to the same DB_*
 * variables the application uses for local development.
 *
 * The npm scripts pass `--database-url-var MIGRATE_DATABASE_URL` so this
 * config object (including its `ssl` setting) is used instead of node-pg-migrate
 * silently reading the raw DATABASE_URL environment variable.
 *
 * Migration files live in ./migrations and are SQL, so they are independent of
 * the package's ESM ("type": "module") setting.
 */

function pgConfigFromUrl(value) {
  const url = new URL(value);
  return {
    host: decodeURIComponent(url.hostname).replace(/^\[|\]$/g, ""),
    port: Number(url.port || 5432),
    database: decodeURIComponent(url.pathname.slice(1)),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
  };
}

const databaseUrl = process.env.DATABASE_URL;
const db = databaseUrl
  ? pgConfigFromUrl(databaseUrl)
  : {
      host: process.env.DB_HOST || "localhost",
      port: process.env.DB_PORT ? Number(process.env.DB_PORT) : 5432,
      database: process.env.DB_NAME || "localpros",
      user: process.env.DB_USER || "postgres",
      password: process.env.DB_PASSWORD,
    };

const sslMode = databaseUrl
  ? new URL(databaseUrl).searchParams.get("sslmode")
  : null;
const sslEnabled =
  process.env.DB_SSL === "true" ||
  ["require", "verify-ca", "verify-full", "prefer", "no-verify"].includes(sslMode);
const ssl = sslEnabled
  ? {
      rejectUnauthorized:
        process.env.DB_SSL_REJECT_UNAUTHORIZED !== "false" &&
        sslMode !== "no-verify",
    }
  : undefined;

module.exports = {
  "migrations-dir": "migrations",
  "migrations-table": "pgmigrations",
  ...db,
  ...(ssl ? { ssl } : {}),
};
