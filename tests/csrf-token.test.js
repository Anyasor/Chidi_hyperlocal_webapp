/**
 * Rate limiting on GET /csrf-token. The limit is set low via env *before* the
 * app is imported, so the limiter picks it up at construction time.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startApp } from "./support.mjs";

let base;
let close;

before(async () => {
  ({ base, close } = await startApp({ CSRF_RATE_LIMIT_MAX: "2" }));
});
after(async () => {
  await close();
});

test("GET /csrf-token returns 429 after the configured limit", async () => {
  const statuses = [];
  let token = "";
  for (let i = 0; i < 4; i += 1) {
    const res = await fetch(base + "/csrf-token");
    statuses.push(res.status);
    if (res.status === 200) token = (await res.json()).csrfToken;
  }

  // The first `limit` (2) requests pass; every request after that is throttled.
  assert.notEqual(statuses[0], 429);
  assert.notEqual(statuses[1], 429);
  assert.equal(statuses[2], 429);
  assert.equal(statuses[3], 429);

  // The un-throttled responses still carry a valid double-submit token.
  assert.match(token, /^[0-9a-f]+\.[0-9a-f]+$/);
});
