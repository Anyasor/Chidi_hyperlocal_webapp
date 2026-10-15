/**
 * Logout is POST-only and CSRF-protected; a browser form POST redirects home
 * with the ?signedout=1 marker (which the client uses to clear caches).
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

test("GET /logout is not a route (404)", async () => {
  const cfetch = makeClient(base);
  const res = await cfetch("/logout");
  assert.equal(res.status, 404);
});

test("POST /logout without a CSRF token is rejected with 403", async () => {
  const cfetch = makeClient(base);
  await cfetch("/login");
  const res = await cfetch("/logout", { method: "POST" });
  assert.equal(res.status, 403);
});

test("POST /logout with a valid form token redirects to /?signedout=1", async () => {
  const cfetch = makeClient(base);
  const page = await cfetch("/login");
  const token = extractCsrfToken(await page.text());
  assert.ok(token, "expected a csrf token on the login page");

  const res = await cfetch("/logout", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "text/html",
    },
    body: "_csrf=" + encodeURIComponent(token),
  });

  assert.equal(res.status, 302);
  assert.equal(res.headers.get("location"), "/?signedout=1");
  assert.match(res.headers.get("clear-site-data") || "", /cache/);
});
