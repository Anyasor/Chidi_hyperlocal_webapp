/**
 * LocalPros · tests/jobMessagesHttp.test.js
 * ---------------------------------------------------------------------------
 * HTTP safety for the dashboard chat API (no DB required):
 *   * anonymous GET/POST are JSON 401
 *   * POST still requires the x-csrf-token from <meta name="csrf-token">
 *   * the GET route is not rate-limited, so 4-second polling never sees 429
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startApp, makeClient, extractCsrfToken } from "./support.mjs";

let base;
let close;

before(async () => {
  ({ base, close } = await startApp());
});
after(async () => {
  await close();
});

test("GET /api/messages/:jobId without a session is a JSON 401", async () => {
  const cfetch = makeClient(base);
  const res = await cfetch("/api/messages/42");
  assert.equal(res.status, 401);
  assert.match((await res.json()).error, /unauthorized/i);
});

test("POST /api/messages/:jobId is CSRF-checked before auth", async () => {
  const cfetch = makeClient(base);
  const res = await cfetch("/api/messages/42", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ body: "hello" }),
  });
  assert.equal(res.status, 403, "missing CSRF token is rejected first");
});

test("POST /api/messages/:jobId requires the meta CSRF token", async () => {
  const cfetch = makeClient(base);
  const page = await cfetch("/login");
  const token = extractCsrfToken(await page.text());
  assert.ok(token, "login page issues a csrf token");

  const missing = await cfetch("/api/messages/42", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ body: "hello" }),
  });
  assert.equal(missing.status, 403, "no x-csrf-token header is rejected");

  const withToken = await cfetch("/api/messages/42", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-csrf-token": token,
    },
    body: JSON.stringify({ body: "hello" }),
  });
  assert.equal(withToken.status, 401, "valid CSRF passes through to auth check");
});

test("GET /api/messages/:jobId polling is not blocked by rate limiting", async () => {
  const cfetch = makeClient(base);
  const statuses = [];
  for (let i = 0; i < 20; i += 1) {
    const res = await cfetch("/api/messages/42");
    statuses.push(res.status);
    await res.arrayBuffer();
  }
  assert.ok(statuses.every((status) => status === 401), `unexpected statuses: ${statuses}`);
  assert.ok(!statuses.includes(429), "polling must never hit 429");
});
