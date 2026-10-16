/**
 * LocalPros · tests/integration/passwordResetTokens.test.js
 * Integration coverage for token issue/validate in services/passwordReset.js:
 * the raw token is never stored, requesting again invalidates earlier tokens,
 * the per-account cap holds, and validation rejects used/expired/tampered.
 *
 * Each token-issuing test uses its own fresh account so the 3/hour per-account
 * cap never leaks across tests.
 */
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import {
  createTestPool,
  probeAvailability,
  setupTestDatabase,
  teardownTestDatabase,
} from "./helpers/db.mjs";
import {
  createResetToken,
  findTokenByRaw,
  hashToken,
} from "../../services/passwordReset.js";

const availability = await probeAvailability();
const skip = availability.ok
  ? false
  : `PostGIS test database unavailable (${availability.reason}).`;

describe("password reset tokens (issue + validate)", { skip }, () => {
  let pool;

  before(async () => {
    await setupTestDatabase();
    pool = createTestPool();
  });

  after(async () => {
    if (pool) await pool.end();
    await teardownTestDatabase();
  });

  async function newUser() {
    return (
      await pool.query(
        `insert into users (first_name, last_name, email, role)
         values ('Reset','Tester', 'reset-' || floor(random()*100000000)::int || '@example.com', 'customer')
         returning id`
      )
    ).rows[0].id;
  }

  const storedHashes = async (userId) =>
    (
      await pool.query("select token_hash from password_reset_tokens where user_id=$1", [userId])
    ).rows.map((r) => r.token_hash);

  it("stores only the SHA-256 hash, never the raw token", async () => {
    const userId = await newUser();
    const { token, capped } = await createResetToken({
      userId,
      ip: "1.2.3.4",
      userAgent: "curl/8",
      client: pool,
    });
    assert.equal(capped, false);
    assert.ok(token);

    const hashes = await storedHashes(userId);
    assert.ok(hashes.includes(hashToken(token)), "hash stored");
    assert.ok(!hashes.includes(token), "raw token never stored");

    const exact = await pool.query(
      "select count(*)::int n from password_reset_tokens where token_hash=$1",
      [token]
    );
    assert.equal(exact.rows[0].n, 0);

    const meta = await pool.query(
      "select requested_ip, user_agent from password_reset_tokens where token_hash=$1",
      [hashToken(token)]
    );
    assert.equal(meta.rows[0].requested_ip, "1.2.3.4");
    assert.equal(meta.rows[0].user_agent, "curl/8");
  });

  it("sets expiry ~30 minutes ahead", async () => {
    const userId = await newUser();
    const now = new Date();
    const { token } = await createResetToken({ userId, now, client: pool });
    const row = (
      await pool.query(
        "select created_at, expires_at from password_reset_tokens where token_hash=$1",
        [hashToken(token)]
      )
    ).rows[0];
    const minutes = (new Date(row.expires_at) - new Date(row.created_at)) / 60000;
    assert.ok(minutes >= 29 && minutes <= 31, `expected ~30 min, got ${minutes}`);
  });

  it("validates a fresh token and rejects a tampered one", async () => {
    const userId = await newUser();
    const { token } = await createResetToken({ userId, client: pool });
    const found = await findTokenByRaw(token, { client: pool });
    assert.ok(found);
    assert.equal(found.user_id, userId);

    assert.equal(await findTokenByRaw(token + "x", { client: pool }), null, "tampered");
    assert.equal(await findTokenByRaw("not-a-real-token", { client: pool }), null);
    assert.equal(await findTokenByRaw("", { client: pool }), null);
    assert.equal(await findTokenByRaw(undefined, { client: pool }), null);
  });

  it("rejects a used token", async () => {
    const userId = await newUser();
    const { token } = await createResetToken({ userId, client: pool });
    assert.ok(await findTokenByRaw(token, { client: pool }));
    await pool.query("update password_reset_tokens set used_at=now() where token_hash=$1", [
      hashToken(token),
    ]);
    assert.equal(await findTokenByRaw(token, { client: pool }), null, "used token is invalid");
  });

  it("rejects an expired token", async () => {
    const userId = await newUser();
    const { token, expiresAt } = await createResetToken({ userId, client: pool });
    const justBefore = new Date(expiresAt.getTime() - 60_000);
    const justAfter = new Date(expiresAt.getTime() + 60_000);
    assert.ok(await findTokenByRaw(token, { client: pool, now: justBefore }));
    assert.equal(
      await findTokenByRaw(token, { client: pool, now: justAfter }),
      null,
      "expired token is invalid"
    );
  });

  it("requesting a new token invalidates the earlier one", async () => {
    const userId = await newUser();
    const first = await createResetToken({ userId, client: pool });
    const second = await createResetToken({ userId, client: pool });

    assert.equal(await findTokenByRaw(first.token, { client: pool }), null, "first token invalidated");
    assert.ok(await findTokenByRaw(second.token, { client: pool }), "second token valid");
  });

  it("caps a single account at 3 requests per hour", async () => {
    const userId = await newUser();
    const now = new Date();
    const results = [];
    for (let i = 0; i < 4; i += 1) {
      results.push(await createResetToken({ userId, now, client: pool }));
    }

    assert.deepEqual(
      results.map((r) => r.capped),
      [false, false, false, true],
      "first three succeed, the fourth is capped"
    );
    assert.ok(results[0].token && results[1].token && results[2].token);
    assert.equal(results[3].token, null, "capped request issues no token");
  });
});
