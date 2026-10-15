/**
 * CSRF (double-submit cookie) behaviour for the auth endpoints.
 * Uses a real HTTP server and a cookie-jar client — no DB required.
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

test("GET /login issues a CSRF token", async () => {
  const cfetch = makeClient(base);
  const res = await cfetch("/login");
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(extractCsrfToken(html), /^[0-9a-f]+\.[0-9a-f]+$/);
});

test("POST /login without a token is rejected with 403", async () => {
  const cfetch = makeClient(base);
  await cfetch("/login"); // establish the session + CSRF cookie
  const res = await cfetch("/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identity: "nobody@example.com", password: "x" }),
  });
  assert.equal(res.status, 403);
  assert.match((await res.json()).error, /csrf/i);
});

test("POST /login with a forged token is rejected with 403", async () => {
  const cfetch = makeClient(base);
  await cfetch("/login");
  const res = await cfetch("/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-csrf-token": "not-a-real-token" },
    body: JSON.stringify({ identity: "nobody@example.com", password: "x" }),
  });
  assert.equal(res.status, 403);
});

test("POST /signup without a token is rejected with 403", async () => {
  const cfetch = makeClient(base);
  await cfetch("/signup");
  const res = await cfetch("/signup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Test User", email: "t@example.com", password: "x" }),
  });
  assert.equal(res.status, 403);
});
