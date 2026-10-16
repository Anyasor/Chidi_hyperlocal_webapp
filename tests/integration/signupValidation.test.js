/**
 * LocalPros · tests/integration/signupValidation.test.js
 * Proves that signup uses the SAME shared validator as password reset
 * (lib/password.js): short, over-long and password==email are all rejected,
 * and a valid signup still works. Runs against the isolated localpros_test DB.
 */
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { probeAvailability, setupTestDatabase, teardownTestDatabase } from "./helpers/db.mjs";

const availability = await probeAvailability();
const skip = availability.ok
  ? false
  : `PostGIS test database unavailable (${availability.reason}).`;

describe("signup password validation (shared validator)", { skip }, () => {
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
      AUTH_RATE_LIMIT_MAX: "1000",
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
    const res = await cfetch("/signup");
    return extractCsrfToken(await res.text());
  }

  function signup(body, token) {
    return cfetch("/signup", {
      method: "POST",
      headers: { "content-type": "application/json", "x-csrf-token": token },
      body: JSON.stringify(body),
    });
  }

  const email = () => `si-${Math.floor(Math.random() * 1e9)}@example.com`;

  it("rejects a short password", async () => {
    const token = await csrf();
    const res = await signup({ name: "Sam Short", email: email(), password: "short" }, token);
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, /at least 8 characters/i);
  });

  it("rejects a password longer than 72 bytes", async () => {
    const token = await csrf();
    const res = await signup(
      { name: "Long Pass", email: email(), password: "a".repeat(73) },
      token
    );
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, /too long/i);
  });

  it("rejects a password equal to the email", async () => {
    const token = await csrf();
    const addr = email();
    const res = await signup({ name: "Same Email", email: addr, password: addr }, token);
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, /different from your email/i);
  });

  it("creates the account with a valid password", async () => {
    const token = await csrf();
    const res = await signup({ name: "Val Id", email: email(), password: "s3cret-password" }, token);
    assert.equal(res.status, 201);
    assert.equal((await res.json()).message, "Account created.");
  });
});
