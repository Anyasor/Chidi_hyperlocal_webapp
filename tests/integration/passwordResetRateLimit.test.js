/**
 * LocalPros · tests/integration/passwordResetRateLimit.test.js
 * Rate-limit coverage for the reset routes. Booted with low limits via env so
 * the 429 paths are exercised deterministically. Runs in its own process, so
 * the module-level limiter state is isolated from the functional HTTP tests.
 *
 * Config here: per-email forgot limit = 1, per-IP forgot limit = 3,
 * per-IP reset limit = 1.
 */
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { probeAvailability, setupTestDatabase, teardownTestDatabase } from "./helpers/db.mjs";

const availability = await probeAvailability();
const skip = availability.ok
  ? false
  : `PostGIS test database unavailable (${availability.reason}).`;

describe("password reset rate limits", { skip }, () => {
  let closeApp;
  let cfetch;
  let extractCsrfToken;
  let originalDbName;

  before(async () => {
    await setupTestDatabase();

    const support = await import("../support.mjs");
    extractCsrfToken = support.extractCsrfToken;
    originalDbName = process.env.DB_NAME;
    const app = await support.startApp({
      DB_NAME: "localpros_test",
      MAIL_TRANSPORT: "console",
      FORGOT_PASSWORD_RATE_LIMIT_MAX: "4", // per IP
      FORGOT_PASSWORD_EMAIL_RATE_LIMIT_MAX: "2", // per email
      RESET_PASSWORD_RATE_LIMIT_MAX: "1", // per IP
    });
    closeApp = app.close;
    cfetch = support.makeClient(app.base);
  });

  after(async () => {
    if (closeApp) await closeApp();
    if (originalDbName === undefined) delete process.env.DB_NAME;
    else process.env.DB_NAME = originalDbName;
    await teardownTestDatabase();
  });

  async function csrf() {
    const res = await cfetch("/forgot-password");
    return extractCsrfToken(await res.text());
  }

  function forgot(email, token) {
    return cfetch("/forgot-password", {
      method: "POST",
      headers: { "content-type": "application/json", "x-csrf-token": token },
      body: JSON.stringify({ email }),
    });
  }

  function reset(token, csrfTok) {
    return cfetch("/reset-password", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        _csrf: csrfTok,
        token,
        password: "new-password-456",
        confirmPassword: "new-password-456",
      }).toString(),
    });
  }

  it("enforces the per-email and per-IP caps on /forgot-password", async () => {
    const token = await csrf();

    // Per-email cap is 2: two for A are allowed, the third is blocked.
    assert.equal((await forgot("a@example.com", token)).status, 200); // ip1 email1
    assert.equal((await forgot("a@example.com", token)).status, 200); // ip2 email2
    const blocked = await forgot("a@example.com", token); // ip3 email3 > 2
    assert.equal(blocked.status, 429);
    assert.match(await blocked.text(), /Too many requests/);

    // A different email is still fine until the per-IP cap (4) is hit.
    assert.equal((await forgot("b@example.com", token)).status, 200); // ip4
    const ipBlocked = await forgot("c@example.com", token); // ip5 > 4
    assert.equal(ipBlocked.status, 429);
    assert.match(await ipBlocked.text(), /Too many requests/);
  });

  it("enforces the per-IP cap on /reset-password", async () => {
    const token = await csrf();
    // Invalid token on a plain form post renders the friendly page (200).
    assert.equal((await reset("nope", token)).status, 200); // 1st allowed
    const second = await reset("nope", token); // 2nd: over the cap (1)
    assert.equal(second.status, 429);
    assert.match(await second.text(), /Too many requests/);
  });
});
