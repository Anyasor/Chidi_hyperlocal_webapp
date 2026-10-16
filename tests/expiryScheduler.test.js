/**
 * LocalPros · tests/expiryScheduler.test.js
 * Unit tests for the scheduler's enable/disable logic (no database access).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { startExpiryScheduler } from "../services/expiry.js";

const env = { ...process.env };

function restoreEnv() {
  for (const key of ["NODE_ENV", "EXPIRY_SCHEDULER", "EXPIRY_SWEEP_MS"]) {
    if (env[key] === undefined) delete process.env[key];
    else process.env[key] = env[key];
  }
}

test("startExpiryScheduler is disabled under NODE_ENV=test", () => {
  process.env.NODE_ENV = "test";
  delete process.env.EXPIRY_SCHEDULER;
  try {
    assert.equal(startExpiryScheduler(), null);
  } finally {
    restoreEnv();
  }
});

test("startExpiryScheduler is disabled when EXPIRY_SCHEDULER=off", () => {
  process.env.NODE_ENV = "production";
  process.env.EXPIRY_SCHEDULER = "off";
  try {
    assert.equal(startExpiryScheduler(), null);
  } finally {
    restoreEnv();
  }
});

test("startExpiryScheduler returns a stop() when enabled and never blocks exit", () => {
  process.env.NODE_ENV = "production";
  delete process.env.EXPIRY_SCHEDULER;
  delete process.env.EXPIRY_SWEEP_MS;
  try {
    const handle = startExpiryScheduler({ intervalMs: 3_600_000 });
    assert.ok(handle && typeof handle.stop === "function");
    handle.stop();
  } finally {
    restoreEnv();
  }
});
