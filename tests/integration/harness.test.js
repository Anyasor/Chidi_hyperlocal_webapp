/**
 * LocalPros · tests/integration/harness.test.js
 * ---------------------------------------------------------------------------
 * 1. Unit tests for the safety guards in helpers/db.mjs (no database needed).
 * 2. A PostGIS-backed smoke test proving the integration harness provisions a
 *    fresh `localpros_test` database from the baseline + migrations.
 *
 * The integration block SKIPS cleanly when no PostGIS server is reachable.
 */
import { test, describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import {
  assertSafeTarget,
  probeAvailability,
  setupTestDatabase,
  teardownTestDatabase,
  withTestDb,
  TEST_DB_NAME,
} from "./helpers/db.mjs";

/* ------------------------------------------------------------------ guards */

test("assertSafeTarget accepts the dedicated test database", () => {
  assert.doesNotThrow(() => assertSafeTarget(TEST_DB_NAME));
});

test("assertSafeTarget refuses the developer database by name", () => {
  assert.throws(() => assertSafeTarget("chideHyperlocal"), /Refusing/);
});

test("assertSafeTarget refuses any name other than localpros_test", () => {
  assert.throws(() => assertSafeTarget("localpros"), /Refusing/);
  assert.throws(() => assertSafeTarget("postgres"), /Refusing/);
  assert.throws(() => assertSafeTarget(""), /Refusing/);
});

test("assertSafeTarget refuses a target that equals DB_NAME", () => {
  const previous = process.env.DB_NAME;
  process.env.DB_NAME = TEST_DB_NAME;
  try {
    assert.throws(() => assertSafeTarget(TEST_DB_NAME), /Refusing/);
  } finally {
    if (previous === undefined) delete process.env.DB_NAME;
    else process.env.DB_NAME = previous;
  }
});

test("assertSafeTarget still allows localpros_test when DB_NAME is unrelated", () => {
  const previous = process.env.DB_NAME;
  process.env.DB_NAME = "chideHyperlocal";
  try {
    assert.doesNotThrow(() => assertSafeTarget(TEST_DB_NAME));
  } finally {
    if (previous === undefined) delete process.env.DB_NAME;
    else process.env.DB_NAME = previous;
  }
});

/* ------------------------------------------------------- integration (PostGIS) */

const availability = await probeAvailability();
const skip = availability.ok
  ? false
  : `PostGIS test database unavailable (${availability.reason}).`;

describe("PostGIS integration harness", { skip }, () => {
  before(async () => {
    await setupTestDatabase();
  });

  after(async () => {
    await teardownTestDatabase();
  });

  it("provisions localpros_test with PostGIS enabled", async () => {
    await withTestDb(async (client) => {
      const db = await client.query("select current_database() as name");
      assert.equal(db.rows[0].name, TEST_DB_NAME);

      const postgis = await client.query("select postgis_version() as v");
      assert.match(postgis.rows[0].v, /^\d+\.\d+/);
    });
  });

  it("applies the baseline schema", async () => {
    await withTestDb(async (client) => {
      const expected = [
        "users",
        "addresses",
        "jobs",
        "service_categories",
        "provider_services",
        "session",
        "pgmigrations",
      ];
      const res = await client.query(
        "select table_name from information_schema.tables where table_schema = 'public'"
      );
      const tables = new Set(res.rows.map((r) => r.table_name));
      for (const name of expected) {
        assert.ok(tables.has(name), `expected table "${name}" to exist`);
      }
    });
  });

  it("runs node-pg-migrate against the test database", async () => {
    await withTestDb(async (client) => {
      const res = await client.query(
        "select 1 from information_schema.tables where table_schema = 'public' and table_name = 'pgmigrations'"
      );
      assert.equal(res.rowCount, 1);
    });
  });
});
