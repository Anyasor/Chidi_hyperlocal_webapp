/**
 * LocalPros · tests/integration/money.test.js
 * Integration coverage for migrations/1760400001000_job_budget_kobo.sql:
 * existing Naira budgets are converted to integer kobo, the old numeric columns
 * are dropped, ordering is enforced, and the migration is reversible.
 */
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import {
  probeAvailability,
  setupTestDatabase,
  teardownTestDatabase,
  withTestDb,
  runMigrations,
} from "./helpers/db.mjs";

const availability = await probeAvailability();
const skip = availability.ok
  ? false
  : `PostGIS test database unavailable (${availability.reason}).`;

async function expectSqlState(promise, code) {
  await assert.rejects(promise, (err) => {
    assert.equal(err.code, code, `expected SQLSTATE ${code}, got ${err.code}: ${err.message}`);
    return true;
  });
}

async function jobBudgetColumns(client) {
  const res = await client.query(
    "select column_name from information_schema.columns where table_schema='public' and table_name='jobs' and column_name like 'budget%' order by column_name"
  );
  return res.rows.map((r) => r.column_name);
}

describe("job budgets as integer kobo", { skip }, () => {
  before(async () => {
    await setupTestDatabase();
  });

  after(async () => {
    await teardownTestDatabase();
  });

  it("replaces the numeric Naira columns with kobo columns", async () => {
    await withTestDb(async (client) => {
      const cols = await jobBudgetColumns(client);
      assert.deepEqual(cols, ["budget_max_kobo", "budget_min_kobo"]);

      const types = await client.query(
        "select column_name, data_type from information_schema.columns where table_schema='public' and table_name='jobs' and column_name like 'budget%'"
      );
      for (const row of types.rows) {
        assert.equal(row.data_type, "bigint", `${row.column_name} should be bigint`);
      }
    });
  });

  it("converted existing budgets to kobo (x100)", async () => {
    await withTestDb(async (client) => {
      const res = await client.query(
        "select budget_min_kobo, budget_max_kobo from jobs order by id"
      );
      assert.equal(res.rows.length, 3);
      assert.equal(Number(res.rows[0].budget_min_kobo), 1800000); // ₦18,000
      assert.equal(Number(res.rows[0].budget_max_kobo), 2500000); // ₦25,000
      assert.equal(Number(res.rows[1].budget_min_kobo), 1200000); // ₦12,000
      assert.equal(res.rows[1].budget_max_kobo, null);
      assert.equal(Number(res.rows[2].budget_min_kobo), 4500000); // ₦45,000
      assert.equal(res.rows[2].budget_max_kobo, null);
    });
  });

  it("rejects negative and mis-ordered budgets", async () => {
    await withTestDb(async (client) => {
      const customer = (
        await client.query("select id from users where email='ada@example.com'")
      ).rows[0];
      const category = (
        await client.query("select id from service_categories order by id limit 1")
      ).rows[0];

      await expectSqlState(
        client.query(
          "insert into jobs (customer_id, category_id, title, status, budget_min_kobo) values ($1,$2,'neg','pending',-5)",
          [customer.id, category.id]
        ),
        "23514"
      );

      await expectSqlState(
        client.query(
          "insert into jobs (customer_id, category_id, title, status, budget_min_kobo, budget_max_kobo) values ($1,$2,'rev','pending',5000,1000)",
          [customer.id, category.id]
        ),
        "23514"
      );
    });
  });

  it("is reversible: down restores numeric Naira, up re-applies kobo", async () => {
    const MIGRATION = "1760400001000_job_budget_kobo";

    await runMigrations({ direction: "down", file: MIGRATION });
    await withTestDb(async (client) => {
      const cols = await jobBudgetColumns(client);
      assert.deepEqual(cols, ["budget_max", "budget_min"]);
      const res = await client.query("select budget_min from jobs order by id limit 1");
      assert.equal(Number(res.rows[0].budget_min), 18000);
    });

    await runMigrations({ direction: "up" });
    await withTestDb(async (client) => {
      const cols = await jobBudgetColumns(client);
      assert.deepEqual(cols, ["budget_max_kobo", "budget_min_kobo"]);
      const res = await client.query("select budget_min_kobo from jobs order by id limit 1");
      assert.equal(Number(res.rows[0].budget_min_kobo), 1800000);
    });
  });
});
