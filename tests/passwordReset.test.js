/**
 * LocalPros · tests/passwordReset.test.js
 * Unit tests for the token primitives in services/passwordReset.js (no DB).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_TTL_MINUTES,
  MAX_TTL_MINUTES,
  generateToken,
  hashToken,
  resetTtlMinutes,
  safeEqual,
  truncateUserAgent,
} from "../services/passwordReset.js";

test("generateToken returns a unique 43-char base64url token", () => {
  const a = generateToken();
  const b = generateToken();
  assert.equal(a.length, 43);
  assert.match(a, /^[A-Za-z0-9_-]+$/);
  assert.notEqual(a, b);
});

test("hashToken is a deterministic 64-char sha256 hex that is not the token", () => {
  const token = generateToken();
  const hash = hashToken(token);
  assert.equal(hash.length, 64);
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.equal(hashToken(token), hash, "deterministic");
  assert.notEqual(hash, token);
  assert.notEqual(hashToken("other"), hash);
});

test("safeEqual compares in constant time semantics", () => {
  assert.equal(safeEqual("abc", "abc"), true);
  assert.equal(safeEqual("abc", "abd"), false);
  assert.equal(safeEqual("abc", "abcd"), false, "different length is not equal");
  const hash = hashToken("x");
  assert.equal(safeEqual(hash, hashToken("x")), true);
});

test("resetTtlMinutes defaults to 30 and clamps to 120", () => {
  const prev = process.env.PASSWORD_RESET_TTL_MINUTES;
  try {
    delete process.env.PASSWORD_RESET_TTL_MINUTES;
    assert.equal(resetTtlMinutes(), DEFAULT_TTL_MINUTES);
    assert.equal(resetTtlMinutes(), 30);

    process.env.PASSWORD_RESET_TTL_MINUTES = "45";
    assert.equal(resetTtlMinutes(), 45);

    process.env.PASSWORD_RESET_TTL_MINUTES = "999";
    assert.equal(resetTtlMinutes(), MAX_TTL_MINUTES);
    assert.equal(resetTtlMinutes(), 120);

    process.env.PASSWORD_RESET_TTL_MINUTES = "0";
    assert.equal(resetTtlMinutes(), DEFAULT_TTL_MINUTES);

    process.env.PASSWORD_RESET_TTL_MINUTES = "abc";
    assert.equal(resetTtlMinutes(), DEFAULT_TTL_MINUTES);
  } finally {
    if (prev === undefined) delete process.env.PASSWORD_RESET_TTL_MINUTES;
    else process.env.PASSWORD_RESET_TTL_MINUTES = prev;
  }
});

test("truncateUserAgent caps the column length and passes null through", () => {
  assert.equal(truncateUserAgent(null), null);
  assert.equal(truncateUserAgent("curl/8"), "curl/8");
  assert.equal(truncateUserAgent("x".repeat(400)).length, 300);
});
