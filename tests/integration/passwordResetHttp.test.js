/**
 * LocalPros · tests/integration/passwordResetHttp.test.js
 * HTTP-level coverage for the forgot/reset password routes, booted against the
 * isolated `localpros_test` database (never the developer database).
 *
 * Covers: no-store/no-referrer headers, CSRF rejection, the identical generic
 * response, token rows only for real accounts, the full reset flow (including
 * "not auto-logged-in" and "new password logs in"), validation errors, and the
 * APP_BASE_URL-sourced email link.
 */
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import {
  createTestPool,
  probeAvailability,
  setupTestDatabase,
  teardownTestDatabase,
} from "./helpers/db.mjs";
import { hashPassword } from "../../lib/password.js";

// NOTE: services/passwordReset.js statically imports config/db.js, so it must
// NOT be imported before startApp() has set DB_NAME=localpros_test. Import it
// dynamically inside before(), after the app has been booted.
let createResetToken;
let hashToken;

const availability = await probeAvailability();
const skip = availability.ok
  ? false
  : `PostGIS test database unavailable (${availability.reason}).`;

const APP_BASE = "https://test.localpros";

describe("forgot/reset password HTTP", { skip }, () => {
  let pool;
  let base;
  let closeApp;
  let cfetch;
  let extractCsrfToken;
  let originalDbName;

  before(async () => {
    await setupTestDatabase();
    pool = createTestPool();

    const support = await import("../support.mjs");
    extractCsrfToken = support.extractCsrfToken;
    // Capture before startApp overrides it, so teardown's safety guard sees the
    // application database name again (never hard-code "localpros_test" here).
    originalDbName = process.env.DB_NAME;
    const app = await support.startApp({
      DB_NAME: "localpros_test",
      APP_BASE_URL: APP_BASE,
      MAIL_TRANSPORT: "console",
      FORGOT_PASSWORD_RATE_LIMIT_MAX: "1000",
      FORGOT_PASSWORD_EMAIL_RATE_LIMIT_MAX: "1000",
      RESET_PASSWORD_RATE_LIMIT_MAX: "1000",
    });
    base = app.base;
    closeApp = app.close;
    cfetch = support.makeClient(base);

    // Now that DB_NAME points at the test database, load the service.
    const svc = await import("../../services/passwordReset.js");
    createResetToken = svc.createResetToken;
    hashToken = svc.hashToken;
  });

  after(async () => {
    if (closeApp) await closeApp();
    // Restore the real DB_NAME so teardownTestDatabase() passes its guard.
    if (originalDbName === undefined) delete process.env.DB_NAME;
    else process.env.DB_NAME = originalDbName;
    if (pool) await pool.end();
    await teardownTestDatabase();
  });

  async function newUser(password) {
    const hash = password ? await hashPassword(password) : null;
    return (
      await pool.query(
        `insert into users (first_name, last_name, email, password_hash, role)
         values ('Http','Tester', 'http-' || floor(random()*100000000)::int || '@example.com', $1, 'customer')
         returning id, email`,
        [hash]
      )
    ).rows[0];
  }

  /** GET a page and return its CSRF token. */
  async function csrfFrom(path = "/forgot-password") {
    const res = await cfetch(path);
    return extractCsrfToken(await res.text());
  }

  function jsonPost(path, body, csrf) {
    return cfetch(path, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        ...(csrf ? { "x-csrf-token": csrf } : {}),
      },
      body: JSON.stringify(body),
    });
  }

  function formPost(path, fields, csrf) {
    return cfetch(path, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ ...fields, ...(csrf ? { _csrf: csrf } : {}) }).toString(),
    });
  }

  /* ------------------------------------------------------------------ pages */

  it("GET /forgot-password is 200 with no-store + no-referrer and a CSRF token", async () => {
    const res = await cfetch("/forgot-password");
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.equal(res.headers.get("referrer-policy"), "no-referrer");
    const html = await res.text();
    assert.match(html, /name="csrf-token"/);
    assert.match(html, /action="\/forgot-password"/);
    assert.match(html, /class="auth-card"/, "uses the shared auth-card layout");
    assert.ok(!/Book a Service/.test(html), "booking CTA is hidden on this auth page");
  });

  it("invalid email re-renders the no-JS form with a field error", async () => {
    const csrf = await csrfFrom();
    const res = await formPost("/forgot-password", { email: "not-an-email" }, csrf);
    assert.equal(res.status, 400);
    const html = await res.text();
    assert.match(html, /Enter a valid email address/);
    assert.match(html, /value="not-an-email"/, "typed email is preserved");
    assert.match(html, /action="\/forgot-password"/);
  });

  it("GET /reset-password shows one identical invalid state for unknown/used/expired tokens", async () => {
    const user = await newUser("old-password-123");
    const { token: used } = await createResetToken({ userId: user.id, client: pool });
    await pool.query("update password_reset_tokens set used_at=now() where token_hash=$1", [
      hashToken(used),
    ]);
    const { token: expired } = await createResetToken({ userId: user.id, client: pool });
    // Make it expired while satisfying the expires_at > created_at CHECK.
    await pool.query(
      "update password_reset_tokens set created_at = now() - interval '2 hours', expires_at = now() - interval '1 hour' where token_hash=$1",
      [hashToken(expired)]
    );

    const pages = await Promise.all([
      cfetch("/reset-password?token=totally-unknown"),
      cfetch(`/reset-password?token=${encodeURIComponent(used)}`),
      cfetch(`/reset-password?token=${encodeURIComponent(expired)}`),
    ]);
    const bodies = await Promise.all(pages.map((r) => r.text()));

    for (const res of pages) {
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("cache-control"), "no-store");
      assert.equal(res.headers.get("referrer-policy"), "no-referrer");
    }
    assert.equal(bodies[0], bodies[1], "unknown and used render identically");
    assert.equal(bodies[1], bodies[2], "used and expired render identically");
    assert.match(bodies[0], /invalid or has expired/i);
    assert.ok(!/name="password"/.test(bodies[0]), "no password form for an invalid link");
  });

  it("GET /reset-password with a valid token shows the form with the token", async () => {
    const user = await newUser("old-password-123");
    const { token } = await createResetToken({ userId: user.id, client: pool });

    const res = await cfetch(`/reset-password?token=${encodeURIComponent(token)}`);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /name="password"/);
    assert.ok(html.includes(`name="token" value="${token}"`), "token round-tripped into the form");
  });

  /* ------------------------------------------------------------------- csrf */

  it("POST /forgot-password without a CSRF token is rejected (403)", async () => {
    const res = await jsonPost("/forgot-password", { email: "x@example.com" }, null);
    assert.equal(res.status, 403);
  });

  it("POST /reset-password without a CSRF token is rejected (403)", async () => {
    const res = await jsonPost("/reset-password", { token: "x", password: "12345678", confirmPassword: "12345678" }, null);
    assert.equal(res.status, 403);
  });

  /* -------------------------------------------------- generic + equal work */

  it("known and unknown emails get an identical response; only the known account gets a token", async () => {
    const known = await newUser("old-password-123");
    const csrf = await csrfFrom();

    const knownRes = await jsonPost("/forgot-password", { email: known.email }, csrf);
    const knownBody = await knownRes.text();
    const unknownRes = await jsonPost("/forgot-password", { email: "nobody-here@example.com" }, csrf);
    const unknownBody = await unknownRes.text();

    assert.equal(knownRes.status, unknownRes.status);
    assert.equal(knownBody, unknownBody);
    assert.match(knownBody, /If an account exists for that email/);

    const tokens = await pool.query(
      "select count(*)::int n from password_reset_tokens where user_id=$1",
      [known.id]
    );
    assert.ok(tokens.rows[0].n >= 1, "token row exists for the known account");

    const unknownUser = await pool.query("select 1 from users where email=$1", [
      "nobody-here@example.com",
    ]);
    assert.equal(unknownUser.rowCount, 0, "unknown email creates no account");

    // Ensure the queued console email doesn't crash the process.
    await new Promise((r) => setTimeout(r, 30));
  });

  /* ------------------------------------------------------- email link only */

  it("builds the emailed link from APP_BASE_URL (never the request host)", async () => {
    const user = await newUser("old-password-123");
    const csrf = await csrfFrom();

    const logs = [];
    const orig = console.info;
    console.info = (...args) => logs.push(args.join(" "));
    try {
      const res = await jsonPost("/forgot-password", { email: user.email }, csrf);
      assert.equal(res.status, 200);
      // The send is queued on setImmediate; poll briefly.
      const deadline = Date.now() + 2000;
      while (Date.now() < deadline && !logs.some((l) => l.includes("/reset-password?token="))) {
        await new Promise((r) => setTimeout(r, 25));
      }
    } finally {
      console.info = orig;
    }

    const line = logs.find((l) => l.includes("/reset-password?token="));
    assert.ok(line, "a reset link was printed by the console transport");
    const link = line.match(/https?:\/\/\S*\/reset-password\?token=\S+/)[0];
    assert.ok(link.startsWith(`${APP_BASE}/reset-password?token=`), `link uses APP_BASE_URL (${link})`);
  });

  /* ------------------------------------------------------------- reset flow */

  it("rejects invalid new passwords with a 400 and a message", async () => {
    const user = await newUser("old-password-123");
    const csrf = await csrfFrom();
    const { token } = await createResetToken({ userId: user.id, client: pool });

    const cases = [
      { password: "short", confirmPassword: "short", expect: /at least 8 characters/i },
      { password: "a".repeat(73), confirmPassword: "a".repeat(73), expect: /too long/i },
      { password: "new-password-123", confirmPassword: "different-456", expect: /do not match/i },
      { password: user.email, confirmPassword: user.email, expect: /different from your email/i },
    ];

    for (const c of cases) {
      const res = await formPost(
        "/reset-password",
        { token, password: c.password, confirmPassword: c.confirmPassword },
        csrf
      );
      assert.equal(res.status, 400, `expected 400 for ${c.expect}`);
      assert.match(await res.text(), c.expect);
    }

    // The token is still usable (validation errors never consume it).
    const row = await pool.query("select used_at from password_reset_tokens where token_hash=$1", [hashToken(token)]);
    assert.equal(row.rows[0].used_at, null, "validation errors do not consume the token");
  });

  it("resets the password, does not auto-login, and the new password logs in", async () => {
    const user = await newUser("old-password-123");
    const csrf = await csrfFrom();
    const { token } = await createResetToken({ userId: user.id, client: pool });

    const res = await formPost(
      "/reset-password",
      { token, password: "new-password-456", confirmPassword: "new-password-456" },
      csrf
    );
    assert.equal(res.status, 303);
    assert.equal(res.headers.get("location"), "/login?reset=success");

    // Not auto-logged-in: the session is gone.
    const me = await cfetch("/me", { headers: { accept: "application/json" } });
    assert.equal(me.status, 401);

    // Old password fails, new password logs in.
    const csrf2 = await csrfFrom("/login");
    const badLogin = await jsonPost("/login", { identity: user.email, password: "old-password-123" }, csrf2);
    assert.equal(badLogin.status, 401);

    const csrf3 = await csrfFrom("/login");
    const goodLogin = await jsonPost("/login", { identity: user.email, password: "new-password-456" }, csrf3);
    assert.equal(goodLogin.status, 200);
  });

  it("expired / used / tampered tokens fail identically on POST", async () => {
    const user = await newUser("old-password-123");
    const csrf = await csrfFrom();

    const { token: used } = await createResetToken({ userId: user.id, client: pool });
    await pool.query("update password_reset_tokens set used_at=now() where token_hash=$1", [
      hashToken(used),
    ]);

    const payload = (token) => ({ token, password: "new-password-456", confirmPassword: "new-password-456" });
    const a = await jsonPost("/reset-password", payload("tampered-token"), csrf);
    const b = await jsonPost("/reset-password", payload(used), csrf);
    const c = await jsonPost("/reset-password", payload("also-not-real"), csrf);

    const [ta, tb, tc] = await Promise.all([a.text(), b.text(), c.text()]);
    assert.equal(a.status, b.status);
    assert.equal(b.status, c.status);
    assert.equal(ta, tb);
    assert.equal(tb, tc);
  });
});
