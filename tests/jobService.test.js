/**
 * LocalPros · tests/jobService.test.js
 * Unit tests for the explicit transition table + label map (no database).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ALLOWED_TRANSITIONS,
  JOB_STATUS,
  JOB_STATUS_LABELS,
  canTransition,
  statusLabel,
} from "../services/jobService.js";

test("JOB_STATUS exposes the database enum values", () => {
  assert.deepEqual(Object.values(JOB_STATUS).sort(), [
    "accepted",
    "assigned",
    "canceled",
    "completed",
    "in_progress",
    "pending",
  ]);
});

test("only a provider may claim a pending job", () => {
  assert.equal(canTransition("pending", "accepted", "provider"), true);
  assert.equal(canTransition("pending", "accepted", "customer"), false);
  assert.equal(canTransition("pending", "accepted", "admin"), false);
});

test("a customer or admin may cancel a pending job", () => {
  assert.equal(canTransition("pending", "canceled", "customer"), true);
  assert.equal(canTransition("pending", "canceled", "admin"), true);
  assert.equal(canTransition("pending", "canceled", "provider"), false);
});

test("only the assigned provider starts work", () => {
  assert.equal(canTransition("accepted", "in_progress", "provider"), true);
  assert.equal(canTransition("accepted", "in_progress", "customer"), false);
  assert.equal(canTransition("assigned", "in_progress", "provider"), true);
});

test("completion is allowed for the provider or an admin", () => {
  assert.equal(canTransition("in_progress", "completed", "provider"), true);
  assert.equal(canTransition("in_progress", "completed", "admin"), true);
  assert.equal(canTransition("in_progress", "completed", "customer"), false);
});

test("only an admin may cancel work already in progress", () => {
  assert.equal(canTransition("in_progress", "canceled", "admin"), true);
  assert.equal(canTransition("in_progress", "canceled", "customer"), false);
  assert.equal(canTransition("in_progress", "canceled", "provider"), false);
});

test("terminal states allow no further transitions", () => {
  assert.deepEqual(ALLOWED_TRANSITIONS.completed, {});
  assert.deepEqual(ALLOWED_TRANSITIONS.canceled, {});
  for (const role of ["customer", "provider", "admin"]) {
    assert.equal(canTransition("completed", "canceled", role), false);
    assert.equal(canTransition("canceled", "pending", role), false);
  }
});

test("unknown statuses or roles never transition", () => {
  assert.equal(canTransition("nonsense", "accepted", "provider"), false);
  assert.equal(canTransition("pending", "nonsense", "provider"), false);
  assert.equal(canTransition("pending", "accepted", "nonsense"), false);
  assert.equal(canTransition("pending", "accepted", null), false);
});

test("statusLabel resolves the Confirmed vocabulary in one place", () => {
  assert.equal(statusLabel("pending"), "Pending");
  assert.equal(statusLabel("accepted"), "Confirmed");
  assert.equal(statusLabel("assigned"), "Confirmed");
  assert.equal(statusLabel("in_progress"), "In Progress");
  assert.equal(statusLabel("completed"), "Completed");
  assert.equal(statusLabel("canceled"), "Canceled");
  assert.equal(statusLabel("weird"), "weird");
  assert.equal(statusLabel(null), "");
  assert.deepEqual(Object.keys(JOB_STATUS_LABELS).sort(), Object.values(JOB_STATUS).sort());
});
