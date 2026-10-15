/**
 * Role whitelist: only "provider" is ever preserved; every other value
 * (including attempts to self-assign "admin") normalizes to "customer".
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeRole } from "../controllers/authController.js";

test("normalizeRole keeps 'provider'", () => {
  assert.equal(normalizeRole("provider"), "provider");
});

test("normalizeRole maps 'customer' to 'customer'", () => {
  assert.equal(normalizeRole("customer"), "customer");
});

test("normalizeRole rejects privilege escalation attempts", () => {
  for (const value of [
    "admin",
    "ADMIN",
    "Admin",
    "PROVIDER",
    "Provider",
    "root",
    "superuser",
    "",
    " ",
    null,
    undefined,
    0,
    {},
    [],
  ]) {
    assert.equal(normalizeRole(value), "customer", `expected customer for ${String(value)}`);
  }
});
