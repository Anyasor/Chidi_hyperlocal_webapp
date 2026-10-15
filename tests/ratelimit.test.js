/**
 * Rate limiting on the search API. The limit is set low via env *before* the
 * app is imported, so the limiter picks it up at construction time.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startApp } from "./support.mjs";

let base;
let close;

before(async () => {
  ({ base, close } = await startApp({ SEARCH_RATE_LIMIT_MAX: "2" }));
});
after(async () => {
  await close();
});

test("GET /api/search returns 429 after the configured limit", async () => {
  const statuses = [];
  for (let i = 0; i < 4; i += 1) {
    const res = await fetch(base + "/api/search");
    statuses.push(res.status);
  }

  // The first `limit` requests pass the limiter (they may be 200 or 503
  // depending on DB availability), every request after that is throttled.
  assert.notEqual(statuses[0], 429);
  assert.notEqual(statuses[1], 429);
  assert.equal(statuses[2], 429);
  assert.equal(statuses[3], 429);
});
