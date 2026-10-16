/**
 * LocalPros · tests/integration/passwordResetTable.test.js
 * Integration coverage for migrations/1760400002000_password_reset_tokens.sql:
 * the table shape/constraints, the FK cascade, and the batched, idempotent
 * 7-day cleanup in services/expiry.js.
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
import { cleanupPasswordResetTokens, runExpirySweep } from "../../services/expiry.js";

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

const HEX64 = "a".repeat(64);

async function seedUser(client) {
  const res = await client.query(
    `insert into users (first_name, last_name, email, role)
     values ('Reset','Tester', 'reset-' || floor(random()*1000000)::int || '@example.com', 'customer')
     returning id`
  );
  return res.rows[0].id;
}

describe("password_reset_tokens table", { skip }, () => {
  before(async () => {
    await setupTestDatabase();
  });

  after(async () => {
    await teardownTestDatabase();
  });

  it("exists with the expected columns", async () => {
    await withTestDb(async (client) => {
      const cols = await client.query(
        `select column_name, is_nullable, data_type
           from information_schema.columns
          where table_schema='public' and table_name='password_reset_tokens'
          order by ordinal_position`
      );
      const byName = Object.fromEntries(cols.rows.map((r) => [r.column_name, r]));
      for (const name of [
        "id",
        "user_id",
        "token_hash",
        "created_at",
        "expires_at",
        "used_at",
        "requested_ip",
        "user_agent",
      ]) {
        assert.ok(byName[name], `missing column ${name}`);
      }
      assert.equal(byName.used_at.is_nullable, "YES", "used_at must be nullable");
      assert.equal(byName.expires_at.is_nullable, "NO", "expires_at must be NOT NULL");
    });
  });

  it("enforces a 64-char sha256 token_hash and expiry ordering", async () => {
    await withTestDb(async (client) => {
      const userId = await seedUser(client);

      await expectSqlState(
        client.query(
          "insert into password_reset_tokens (user_id, token_hash, expires_at) values ($1, 'tooshort', now() + interval '30 min')",
          [userId]
        ),
        "23514"
      );
      await expectSqlState(
        client.query(
          "insert into password_reset_tokens (user_id, token_hash, expires_at) values ($1, $2, now() - interval '1 min')",
          [userId, HEX64]
        ),
        "23514"
      );
      // duplicate hash
      await client.query(
        "insert into password_reset_tokens (user_id, token_hash, expires_at) values ($1, $2, now() + interval '30 min')",
        [userId, HEX64]
      );
      await expectSqlState(
        client.query(
          "insert into password_reset_tokens (user_id, token_hash, expires_at) values ($1, $2, now() + interval '30 min')",
          [userId, HEX64]
        ),
        "23505"
      );
    });
  });

  it("cascades when the owning user is deleted", async () => {
    await withTestDb(async (client) => {
      const userId = await seedUser(client);
      await client.query(
        "insert into password_reset_tokens (user_id, token_hash, expires_at) values ($1, $2, now() + interval '30 min')",
        [userId, "b".repeat(64)]
      );
      await client.query("delete from users where id=$1", [userId]);
      const remaining = await client.query(
        "select count(*)::int as n from password_reset_tokens where user_id=$1",
        [userId]
      );
      assert.equal(remaining.rows[0].n, 0);
    });
  });

  it("cleanup deletes rows older than the retention window and is idempotent", async () => {
    await withTestDb(async (client) => {
      const userId = await seedUser(client);
      const insert = (hash, createdDaysAgo) =>
        client.query(
          `insert into password_reset_tokens (user_id, token_hash, created_at, expires_at)
           values ($1, $2, now() - ($3 || ' days')::interval, now() - ($3 || ' days')::interval + interval '30 min')`,
          [userId, hash, String(createdDaysAgo)]
        );

      await insert("c".repeat(64), 30); // stale
      await insert("d".repeat(64), 8); // stale
      await insert("e".repeat(64), 6); // fresh — kept
      await insert("f".repeat(64), 0); // fresh — kept

      const first = await cleanupPasswordResetTokens({ client });
      assert.equal(first.deleted, 2);

      const kept = await client.query(
        "select token_hash from password_reset_tokens where user_id=$1 order by token_hash",
        [userId]
      );
      assert.deepEqual(
        kept.rows.map((r) => r.token_hash),
        ["e".repeat(64), "f".repeat(64)]
      );

      const second = await cleanupPasswordResetTokens({ client });
      assert.equal(second.deleted, 0, "second run finds nothing (idempotent)");
    });
  });

  it("cleanup respects the batch size (deletes in chunks)", async () => {
    await withTestDb(async (client) => {
      const userId = await seedUser(client);
      for (let i = 0; i < 7; i += 1) {
        await client.query(
          `insert into password_reset_tokens (user_id, token_hash, created_at, expires_at)
           values ($1, $2, now() - interval '20 days', now() - interval '20 days' + interval '30 min')`,
          [userId, i.toString(16).padStart(64, "0")]
        );
      }
      const result = await cleanupPasswordResetTokens({ client, batchSize: 3 });
      assert.equal(result.deleted, 7);
    });
  });

  it("runExpirySweep includes the token cleanup", async () => {
    await withTestDb(async (client) => {
      const userId = await seedUser(client);
      await client.query(
        `insert into password_reset_tokens (user_id, token_hash, created_at, expires_at)
         values ($1, $2, now() - interval '20 days', now() - interval '20 days' + interval '30 min')`,
        [userId, "9".repeat(64)]
      );
      const summary = await runExpirySweep({ client });
      assert.equal(summary.tokens.deleted, 1);
      assert.ok(summary.quotes && summary.jobs, "other sweeps still reported");
    });
  });

  it("is reversible: down drops the table, up recreates it", async () => {
    const present = async () =>
      withTestDb(async (client) => {
        const res = await client.query(
          "select to_regclass('public.password_reset_tokens') as t"
        );
        return res.rows[0].t;
      });

    assert.equal(await present(), "password_reset_tokens");
    await runMigrations({ direction: "down", file: "1760400002000_password_reset_tokens" });
    assert.equal(await present(), null);
    await runMigrations({ direction: "up" });
    assert.equal(await present(), "password_reset_tokens");
  });
});
