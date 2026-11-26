/**
 * Render health-check endpoint. It must answer without touching the session
 * store or issuing CSRF/session cookies, so Render probes stay cheap.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startApp } from "./support.mjs";

let base;
let close;

before(async () => {
  ({ base, close } = await startApp());
});
after(async () => {
  await close();
});

test("GET /healthz returns ok without creating a session", async () => {
  const res = await fetch(base + "/healthz");

  assert.equal(res.status, 200);
  assert.equal(await res.text(), "ok");
  assert.match(res.headers.get("content-type") || "", /text\/plain/);
  assert.deepEqual(res.headers.getSetCookie(), []);
});
