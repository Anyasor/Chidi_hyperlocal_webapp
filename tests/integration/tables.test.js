/**
 * LocalPros · tests/integration/tables.test.js
 * ---------------------------------------------------------------------------
 * Integration coverage for the Phase 2 tables introduced in
 * migrations/1760400000000_job_status_events_and_quotes.sql:
 *   * job_status_events — append-only timeline + backfill of existing jobs
 *   * quotes            — amount/eta/message constraints + one active quote
 *                         per (job, provider)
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

/** Assert a query rejects with a specific PostgreSQL SQLSTATE code. */
async function expectSqlState(promise, code) {
  await assert.rejects(promise, (err) => {
    assert.equal(err.code, code, `expected SQLSTATE ${code}, got ${err.code}: ${err.message}`);
    return true;
  });
}

/** Assert a query rejects with one of the given PostgreSQL SQLSTATE codes. */
async function expectSqlStateOneOf(promise, codes) {
  await assert.rejects(promise, (err) => {
    assert.ok(
      codes.includes(err.code),
      `expected SQLSTATE in [${codes.join(", ")}], got ${err.code}: ${err.message}`
    );
    return true;
  });
}

describe("new tables (job_status_events, quotes)", { skip }, () => {
  before(async () => {
    await setupTestDatabase();
  });

  after(async () => {
    await teardownTestDatabase();
  });

  it("creates job_status_events, quotes and the quote_status enum", async () => {
    await withTestDb(async (client) => {
      const tables = await client.query(
        "select table_name from information_schema.tables where table_schema='public'"
      );
      const names = new Set(tables.rows.map((r) => r.table_name));
      assert.ok(names.has("job_status_events"), "job_status_events missing");
      assert.ok(names.has("quotes"), "quotes missing");

      const enumVals = await client.query(
        "select enumlabel from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'quote_status' order by enumsortorder"
      );
      assert.deepEqual(
        enumVals.rows.map((r) => r.enumlabel),
        ["pending", "accepted", "rejected", "withdrawn", "expired"]
      );
    });
  });

  it("backfilled exactly one 'created' event per existing job", async () => {
    await withTestDb(async (client) => {
      const counts = await client.query(
        "select (select count(*) from jobs)::int as jobs, (select count(*) from job_status_events)::int as events"
      );
      assert.equal(counts.rows[0].jobs, 3);
      assert.equal(counts.rows[0].events, counts.rows[0].jobs);

      const first = await client.query(
        `select distinct on (job_id) job_id, from_status, to_status, actor_role, note
         from job_status_events order by job_id, created_at, id`
      );
      for (const row of first.rows) {
        assert.equal(row.from_status, null);
        assert.equal(row.to_status, "pending");
        assert.equal(row.actor_role, "customer");
        assert.match(row.note, /Backfilled/);
      }
    });
  });

  it("enforces quote amount, eta and message constraints", async () => {
    await withTestDb(async (client) => {
      const job = (await client.query("select id from jobs order by id limit 1")).rows[0];
      const provider = (await client.query("select id from users where role='provider' limit 1")).rows[0];

      // valid
      await client.query(
        "insert into quotes (job_id, provider_id, amount_kobo, eta_minutes) values ($1,$2,$3,$4)",
        [job.id, provider.id, 2500000, 120]
      );

      await expectSqlState(
        client.query("insert into quotes (job_id, provider_id, amount_kobo) values ($1,$2,0)", [job.id, provider.id]),
        "23514"
      );
      await expectSqlState(
        client.query("insert into quotes (job_id, provider_id, amount_kobo) values ($1,$2,-1)", [job.id, provider.id]),
        "23514"
      );
      await expectSqlState(
        client.query("insert into quotes (job_id, provider_id, amount_kobo) values ($1,$2,$3)", [job.id, provider.id, 10000000001]),
        "23514"
      );
      await expectSqlState(
        client.query("insert into quotes (job_id, provider_id, amount_kobo, eta_minutes) values ($1,$2,1000,0)", [job.id, provider.id]),
        "23514"
      );
      await expectSqlStateOneOf(
        client.query("insert into quotes (job_id, provider_id, amount_kobo, message) values ($1,$2,1000,$3)", [
          job.id,
          provider.id,
          "x".repeat(501),
        ]),
        ["22001", "23514"]
      );
      await expectSqlState(
        client.query("insert into quotes (job_id, provider_id, amount_kobo, status) values ($1,$2,1000,'nonsense')", [job.id, provider.id]),
        "22P02"
      );
    });
  });

  it("allows only one active (pending) quote per job+provider", async () => {
    await withTestDb(async (client) => {
      const job = (await client.query("select id from jobs order by id limit 1")).rows[0];
      const provider = (await client.query("select id from users where role='provider' limit 1")).rows[0];

      // the previous test left one pending quote for (job, provider)
      await expectSqlState(
        client.query("insert into quotes (job_id, provider_id, amount_kobo) values ($1,$2,999)", [job.id, provider.id]),
        "23505"
      );

      // once the active quote is withdrawn, a new pending quote is allowed
      const withdrawn = await client.query(
        "update quotes set status='withdrawn' where job_id=$1 and provider_id=$2 and status='pending' returning id",
        [job.id, provider.id]
      );
      assert.equal(withdrawn.rowCount, 1);

      const fresh = await client.query(
        "insert into quotes (job_id, provider_id, amount_kobo) values ($1,$2,1500) returning status",
        [job.id, provider.id]
      );
      assert.equal(fresh.rows[0].status, "pending");
    });
  });

  it("cascades timeline + quotes when a job is deleted", async () => {
    await withTestDb(async (client) => {
      const job = (await client.query("select id from jobs order by id limit 1")).rows[0];
      const before = await client.query(
        "select (select count(*) from job_status_events where job_id=$1)::int as e, (select count(*) from quotes where job_id=$1)::int as q",
        [job.id]
      );
      assert.ok(before.rows[0].e > 0);
      await client.query("delete from jobs where id=$1", [job.id]);
      const after0 = await client.query(
        "select (select count(*) from job_status_events where job_id=$1)::int as e, (select count(*) from quotes where job_id=$1)::int as q",
        [job.id]
      );
      assert.equal(after0.rows[0].e, 0);
      assert.equal(after0.rows[0].q, 0);
    });
  });

  it("is reversible: down removes the tables, up recreates them", async () => {
    const present = async () => {
      return withTestDb(async (client) => {
        const res = await client.query(
          "select table_name from information_schema.tables where table_schema='public' and table_name in ('quotes','job_status_events')"
        );
        return res.rows.map((r) => r.table_name).sort();
      });
    };

    assert.deepEqual(await present(), ["job_status_events", "quotes"]);

    await runMigrations({ direction: "down", file: "1760400000000_job_status_events_and_quotes" });
    assert.deepEqual(await present(), []);

    await runMigrations({ direction: "up" });
    assert.deepEqual(await present(), ["job_status_events", "quotes"]);
  });
});
