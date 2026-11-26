/**
 * LocalPros · config/db.js
 * Shared PostgreSQL connection pool.
 */
import 'dotenv/config';
import pkg from 'pg';

const { Pool } = pkg;

/* A 2s connect budget is too tight for a local dev database: if Windows has
   just resumed from sleep, the resolver/Postgres is briefly busy, or the pool
   is saturated, pg-pool destroys the socket mid-handshake and surfaces
   "Connection terminated due to connection timeout" on every session query.
   Give connections 10s by default (override with DB_CONNECTION_TIMEOUT_MS). */
const connectionTimeoutMillis = Number(
  process.env.DB_CONNECTION_TIMEOUT_MS || 10000
);

/** Parse Render's DATABASE_URL when present; otherwise use the local DB_* vars. */
function pgConfigFromUrl(value) {
  const url = new URL(value);
  return {
    // WHATWG URLs keep IPv6 brackets in hostname; pg wants them removed.
    host: decodeURIComponent(url.hostname).replace(/^\[|\]$/g, ''),
    port: Number(url.port || 5432),
    database: decodeURIComponent(url.pathname.slice(1)),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
  };
}

const databaseUrl = process.env.DATABASE_URL;
const dbConnection = databaseUrl
  ? pgConfigFromUrl(databaseUrl)
  : {
      host: process.env.DB_HOST || '127.0.0.1',
      port: process.env.DB_PORT ? Number(process.env.DB_PORT) : 5432,
      database: process.env.DB_NAME || 'localpros',
      user: process.env.DB_USER || 'postgres',
      password: process.env.DB_PASSWORD,
    };

/* Hosted Postgres (Render, Supabase, Neon) normally requires TLS. Enable it
   explicitly with DB_SSL=true, or through sslmode in DATABASE_URL. By default
   the certificate is verified; set DB_SSL_REJECT_UNAUTHORIZED=false only when
   the provider uses a self-signed certificate (Render's managed DB does). */
const sslMode = databaseUrl
  ? new URL(databaseUrl).searchParams.get('sslmode')
  : null;
const sslEnabled =
  process.env.DB_SSL === 'true' ||
  ['require', 'verify-ca', 'verify-full', 'prefer', 'no-verify'].includes(sslMode);
const ssl = sslEnabled
  ? {
      rejectUnauthorized:
        process.env.DB_SSL_REJECT_UNAUTHORIZED !== 'false' &&
        sslMode !== 'no-verify',
    }
  : undefined;

const pool = new Pool({
  ...dbConnection,
  ...(ssl ? { ssl } : {}),
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis,
  // Detect sockets that died while the machine was asleep instead of letting
  // them hang until the checkout timeout.
  keepAlive: true,
  keepAliveInitialDelayMillis: 5000,
  // A stuck query must not pin a pool slot forever (which exhausts the pool and
  // manifests as the same connection-timeout errors for every other request).
  statement_timeout: 30000,
  query_timeout: 30000,
  application_name: 'localpros',
});

pool.on('error', (err) => {
  console.error('[db] Unexpected idle client error:', err.message);
});

export default pool;
