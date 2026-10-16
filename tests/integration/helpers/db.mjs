/**
 * LocalPros · tests/integration/helpers/db.mjs
 * ---------------------------------------------------------------------------
 * PostGIS-backed integration-test harness.
 *
 * SAFETY CONTRACT (do not weaken):
 *   1. The test database name is HARD-CODED as `localpros_test`.
 *   2. Every destructive step calls assertSafeTarget() first. It throws unless
 *      the target is exactly `localpros_test` AND is unrelated to the
 *      developer's database (DB_NAME / anything named "chideHyperlocal").
 *   3. The DROP statement is a fixed string literal — it is never built from
 *      environment variables.
 *   4. Connection settings come from TEST_DB_* and fall back ONLY to the
 *      server settings DB_HOST/DB_PORT/DB_USER/DB_PASSWORD. DB_NAME is never
 *      read to choose the test database.
 *   5. If the server or PostGIS is unreachable the harness reports
 *      { ok: false, reason } and the tests skip cleanly.
 */
import "dotenv/config";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import runner from "node-pg-migrate";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "../../..");

/** The one and only database this harness may create/modify/drop. */
export const TEST_DB_NAME = "localpros_test";

/** Maintenance database used only to CREATE/DROP the test database. */
const ADMIN_DB_NAME = "postgres";

/** Fixed literal — never interpolated from the environment. */
const DROP_TEST_DB_SQL = "DROP DATABASE IF EXISTS localpros_test";

const BASELINE_SQL_FILES = [
  "docs/sql/schema.sql",
  "docs/sql/seed.sql",
  "docs/sql/migrations/001_standardize_job_status.sql",
  "docs/sql/migrations/002_job_fields_and_provider_services.sql",
  "docs/sql/migrations/003_add_geography_columns.sql",
  "docs/sql/migrations/004_pg_session_table.sql",
];

/**
 * Throw unless `name` is a safe integration-test target.
 * @param {string} name
 */
export function assertSafeTarget(name) {
  if (name !== TEST_DB_NAME) {
    throw new Error(
      `Refusing to touch database "${name}": integration tests may only use "${TEST_DB_NAME}".`
    );
  }
  const dev = String(process.env.DB_NAME || "").toLowerCase();
  const lower = name.toLowerCase();
  if (dev && (lower === dev || lower.includes("chidehyperlocal") || dev.includes(lower))) {
    throw new Error(
      `Refusing to touch database "${name}": it collides with the application database (DB_NAME).`
    );
  }
}

/** Server connection settings shared by the test and admin connections. */
export function serverSettings() {
  return {
    host: process.env.TEST_DB_HOST || process.env.DB_HOST || "localhost",
    port: Number(process.env.TEST_DB_PORT || process.env.DB_PORT || 5432),
    user: process.env.TEST_DB_USER || process.env.DB_USER || "postgres",
    password:
      process.env.TEST_DB_PASSWORD !== undefined
        ? process.env.TEST_DB_PASSWORD
        : process.env.DB_PASSWORD,
  };
}

/** Settings for the test database itself (name is hard-coded). */
export function testDbSettings() {
  assertSafeTarget(TEST_DB_NAME);
  return { ...serverSettings(), database: TEST_DB_NAME };
}

/** A client connected to the maintenance database (never the app DB). */
export function adminClient() {
  return new pg.Client({ ...serverSettings(), database: ADMIN_DB_NAME });
}

/**
 * Probe whether the server + PostGIS are reachable and whether we are allowed
 * to create the test database.
 * @returns {Promise<{ok: boolean, reason?: string}>}
 */
export async function probeAvailability() {
  try {
    const client = adminClient();
    await client.connect();
    try {
      const version = await client.query("select version() as v");
      const ext = await client.query(
        "select 1 from pg_available_extensions where name = 'postgis'"
      );
      const rights = await client.query(
        "select rolcreatedb from pg_roles where rolname = current_user"
      );
      if (!ext.rowCount) {
        return { ok: false, reason: "PostGIS extension is not available on the server." };
      }
      if (!rights.rows[0]?.rolcreatedb) {
        return {
          ok: false,
          reason: `role "${serverSettings().user}" cannot create databases.`,
        };
      }
      return { ok: true, server: version.rows[0].v.split(" ").slice(0, 2).join(" ") };
    } finally {
      await client.end();
    }
  } catch (error) {
    return { ok: false, reason: `${error.code || error.name}: ${error.message}` };
  }
}

async function execSqlFile(client, relativePath) {
  const sql = await readFile(path.join(PROJECT_ROOT, relativePath), "utf8");
  await client.query(sql);
}

/** Retry an async operation a few times (Postgres DROP/CREATE can race). */
async function withRetry(fn, { attempts = 5, delayMs = 250 } = {}) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (attempt < attempts) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }
  throw lastError;
}

const TERMINATE_TEST_DB_CONNECTIONS =
  "select pg_terminate_backend(pid) from pg_stat_activity where datname = 'localpros_test' and pid <> pg_backend_pid()";

/** Force-drop the test database, retrying if a connection lingers. */
async function dropTestDatabase(admin) {
  await withRetry(async () => {
    await admin.query(TERMINATE_TEST_DB_CONNECTIONS);
    assertSafeTarget(TEST_DB_NAME); // re-assert immediately before the DROP
    await admin.query(DROP_TEST_DB_SQL);
  });
}

/**
 * Create a fresh `localpros_test` database and bring it fully up to date:
 * PostGIS extension → baseline schema (docs/sql) → node-pg-migrate migrations.
 */
export async function setupTestDatabase() {
  assertSafeTarget(TEST_DB_NAME);

  const admin = adminClient();
  await admin.connect();
  try {
    await dropTestDatabase(admin);
    await withRetry(() => admin.query(`CREATE DATABASE ${TEST_DB_NAME}`));
  } finally {
    await admin.end();
  }

  const client = new pg.Client(testDbSettings());
  await client.connect();
  try {
    await client.query("CREATE EXTENSION IF NOT EXISTS postgis");
    for (const file of BASELINE_SQL_FILES) {
      await execSqlFile(client, file);
    }
  } finally {
    await client.end();
  }

  await runMigrations({ direction: "up" });
}

/**
 * Run node-pg-migrate against the test database.
 * @param {{direction?: "up"|"down", count?: number, file?: string}} [options]
 */
export async function runMigrations({ direction = "up", count, file } = {}) {
  assertSafeTarget(TEST_DB_NAME);
  return runner({
    databaseUrl: testDbSettings(),
    dir: path.join(PROJECT_ROOT, "migrations"),
    migrationsTable: "pgmigrations",
    direction,
    count,
    file,
    singleTransaction: true,
    verbose: false,
    logger: { debug() {}, info() {}, warn() {}, error() {} },
  });
}

/** Drop the test database. Safe if it does not exist. */
export async function teardownTestDatabase() {
  assertSafeTarget(TEST_DB_NAME);
  const admin = adminClient();
  await admin.connect();
  try {
    await dropTestDatabase(admin);
  } finally {
    await admin.end();
  }
}

/** A pooled-less client connected to the test database. */
export async function connectTestDb() {
  const client = new pg.Client(testDbSettings());
  await client.connect();
  return client;
}

/** A pg.Pool connected to the test database (caller must `.end()` it). */
export function createTestPool() {
  return new pg.Pool({ ...testDbSettings(), max: 4, connectionTimeoutMillis: 4000 });
}

/**
 * Run `fn(client)` against a short-lived test-database client.
 * @template T
 * @param {(client: pg.Client) => Promise<T>} fn
 * @returns {Promise<T>}
 */
export async function withTestDb(fn) {
  const client = await connectTestDb();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

export const projectRoot = PROJECT_ROOT;
