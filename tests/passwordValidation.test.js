/**
 * LocalPros · tests/passwordValidation.test.js
 * Unit tests for the single shared password validator + hasher (lib/password.js),
 * used by both signup and password reset.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcrypt";
import {
  MAX_PASSWORD_BYTES,
  MIN_PASSWORD_LENGTH,
  hashPassword,
  passwordByteLength,
  validatePassword,
  verifyPassword,
} from "../lib/password.js";

test("rejects passwords shorter than the minimum", () => {
  const result = validatePassword("a".repeat(MIN_PASSWORD_LENGTH - 1));
  assert.equal(result.ok, false);
  assert.match(result.error, /at least 8 characters/);
});

test("accepts a password of exactly the minimum length", () => {
  assert.deepEqual(validatePassword("12345678"), { ok: true });
});

test("rejects passwords longer than 72 bytes", () => {
  const tooLong = "a".repeat(MAX_PASSWORD_BYTES + 1);
  const result = validatePassword(tooLong);
  assert.equal(result.ok, false);
  assert.match(result.error, /too long/);
});

test("counts bytes, not characters (multibyte rejection)", () => {
  // "€" is 3 bytes in UTF-8; 25 of them = 75 bytes but only 25 characters.
  const multibyte = "€".repeat(25);
  assert.equal(passwordByteLength(multibyte), 75);
  assert.equal(validatePassword(multibyte).ok, false);
});

test("rejects a password equal to the account email (case-insensitive)", () => {
  const email = "Ada@Example.com";
  assert.equal(validatePassword("ada@example.com", { email }).ok, false);
  assert.match(validatePassword(email, { email }).error, /different from your email/);
});

test("accepts a password different from the email", () => {
  assert.deepEqual(validatePassword("s3cret-password", { email: "ada@example.com" }), { ok: true });
});

test("hashPassword produces a bcrypt hash verifiable with verifyPassword", async () => {
  const hash = await hashPassword("correct horse battery");
  assert.match(hash, /^\$2[aby]\$10\$/, "bcrypt, cost 10");
  assert.equal(await bcrypt.compare("correct horse battery", hash), true);
  assert.equal(await verifyPassword("correct horse battery", hash), true);
  assert.equal(await verifyPassword("wrong", hash), false);
});
