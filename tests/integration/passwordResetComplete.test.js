/**
 * LocalPros · tests/integration/passwordResetComplete.test.js
 * Integration coverage for services/passwordReset.js resetPassword():
 * one-transaction password update + single-use gate, other-token invalidation,
 * and deletion of every session for the user (verified against the real
 * connect-pg-simple `session` table).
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
  resetPassword,
} from "../../services/passwordReset.js";
import { hashPassword, verifyPassword } from "../../lib/password.js";

const availability = await probeAvailability();
const skip = availability.ok
  ? false
  : `PostGIS test database unavailable (${availability.reason}).`;

describe("password reset completion", { skip }, () => {
  let pool;

  before(async () => {
    await setupTestDatabase();
    pool = createTestPool();
  });

  after(async () => {
    if (pool) await pool.end();
    await teardownTestDatabase();
  });

  async function newUser(password = "old-password-123") {
    const hash = await hashPassword(password);
    return (
      await pool.query(
        `insert into users (first_name, last_name, email, password_hash, role)
         values ('Reset','Done', 'done-' || floor(random()*100000000)::int || '@example.com', $1, 'customer')
         returning id, email`,
        [hash]
      )
    ).rows[0];
  }

  async function insertSession(sid, userId, sess = { passport: { user: userId } }) {
    await pool.query(
      `insert into "session" (sid, sess, expire) values ($1, $2::json, now() + interval '1 day')`,
      [sid, JSON.stringify({ cookie: { path: "/" }, ...sess })]
    );
  }

  const sessionExists = async (sid) =>
    (await pool.query('select 1 from "session" where sid=$1', [sid])).rowCount > 0;

  it("changes the password, consumes the token, and reports the user", async () => {
    const user = await newUser("old-password-123");
    const { token } = await createResetToken({ userId: user.id, client: pool });
    const newHash = await hashPassword("new-password-456");

    const result = await resetPassword({ rawToken: token, newPasswordHash: newHash, client: pool });
    assert.equal(result.ok, true);
    assert.equal(result.user.id, user.id);

    const row = (
      await pool.query("select password_hash from users where id=$1", [user.id])
    ).rows[0];
    assert.equal(await verifyPassword("new-password-456", row.password_hash), true, "new password works");
    assert.equal(await verifyPassword("old-password-123", row.password_hash), false, "old password fails");

    const tok = (
      await pool.query("select used_at from password_reset_tokens where token_hash=$1", [hashToken(token)])
    ).rows[0];
    assert.ok(tok.used_at, "token marked used");
    assert.equal(await findTokenByRaw(token, { client: pool }), null, "token no longer valid");
  });

  it("rejects an unknown token without touching any password", async () => {
    const user = await newUser("keep-me-12345");
    const result = await resetPassword({
      rawToken: "definitely-not-a-real-token",
      newPasswordHash: await hashPassword("whatever-12345"),
      client: pool,
    });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "invalid_token");

    const row = (await pool.query("select password_hash from users where id=$1", [user.id])).rows[0];
    assert.equal(await verifyPassword("keep-me-12345", row.password_hash), true, "password unchanged");
  });

  it("cannot reuse a token", async () => {
    const user = await newUser();
    const { token } = await createResetToken({ userId: user.id, client: pool });

    const first = await resetPassword({
      rawToken: token,
      newPasswordHash: await hashPassword("first-change-123"),
      client: pool,
    });
    assert.equal(first.ok, true);

    const second = await resetPassword({
      rawToken: token,
      newPasswordHash: await hashPassword("second-change-456"),
      client: pool,
    });
    assert.equal(second.ok, false);
    assert.equal(second.reason, "invalid_token");

    const row = (await pool.query("select password_hash from users where id=$1", [user.id])).rows[0];
    assert.equal(await verifyPassword("first-change-123", row.password_hash), true);
    assert.equal(await verifyPassword("second-change-456", row.password_hash), false);
  });

  it("two concurrent submissions: exactly one succeeds", async () => {
    const user = await newUser();
    const { token } = await createResetToken({ userId: user.id, client: pool });

    const [a, b] = await Promise.all([
      resetPassword({ rawToken: token, newPasswordHash: await hashPassword("winner-aaaa-1"), client: pool }),
      resetPassword({ rawToken: token, newPasswordHash: await hashPassword("winner-bbbb-2"), client: pool }),
    ]);

    const successes = [a, b].filter((r) => r.ok);
    assert.equal(successes.length, 1, "exactly one submission succeeds");
    assert.equal([a, b].filter((r) => !r.ok).length, 1);

    const row = (await pool.query("select password_hash from users where id=$1", [user.id])).rows[0];
    const matchesA = await verifyPassword("winner-aaaa-1", row.password_hash);
    const matchesB = await verifyPassword("winner-bbbb-2", row.password_hash);
    assert.equal(matchesA || matchesB, true, "the winner's password is the one stored");
    assert.equal(matchesA && matchesB, false, "not both");
  });

  it("deletes every session for the user and leaves others untouched", async () => {
    const a = await newUser();
    const b = await newUser();
    const sidA1 = "sess-a-1";
    const sidA2 = "sess-a-2";
    const sidB1 = "sess-b-1";
    const sidMalformed = "sess-malformed";

    await insertSession(sidA1, a.id);
    await insertSession(sidA2, a.id);
    await insertSession(sidB1, b.id);
    // A non-passport session (or one from another app) must not break the query.
    await insertSession(sidMalformed, null, { cookie: { path: "/" } });

    const { token } = await createResetToken({ userId: a.id, client: pool });
    const result = await resetPassword({
      rawToken: token,
      newPasswordHash: await hashPassword("brand-new-123"),
      client: pool,
    });

    assert.equal(result.ok, true);
    assert.equal(result.sessionsDeleted, 2, "both of the user's sessions deleted");
    assert.equal(await sessionExists(sidA1), false);
    assert.equal(await sessionExists(sidA2), false);
    assert.equal(await sessionExists(sidB1), true, "other user's session kept");
    assert.equal(await sessionExists(sidMalformed), true, "unrelated session kept, no cast error");
  });

  it("consumes any other outstanding tokens for the same user", async () => {
    const user = await newUser();
    const { token: used } = await createResetToken({ userId: user.id, client: pool });
    // Simulate a second outstanding token (e.g. a racing request) inserted directly.
    const otherRaw = "other-outstanding-token-value";
    await pool.query(
      `insert into password_reset_tokens (user_id, token_hash, expires_at)
       values ($1, $2, now() + interval '30 min')`,
      [user.id, hashToken(otherRaw)]
    );

    const result = await resetPassword({
      rawToken: used,
      newPasswordHash: await hashPassword("only-one-1234"),
      client: pool,
    });
    assert.equal(result.ok, true);

    const other = (
      await pool.query("select used_at from password_reset_tokens where token_hash=$1", [hashToken(otherRaw)])
    ).rows[0];
    assert.ok(other.used_at, "the other outstanding token was consumed");
  });
});
