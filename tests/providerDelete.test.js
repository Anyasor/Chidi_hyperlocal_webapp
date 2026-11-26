/**
 * LocalPros · tests/providerDelete.test.js
 * Unit tests for hiding an active job from the provider dashboard (no database).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  getProviderStats,
  hideJobForProvider,
} from "../services/providerService.js";
import { getNavCounts } from "../services/dashboardService.js";

function fakeClient({ rowCount = 1, rows = [{}] } = {}) {
  const calls = [];
  return {
    calls,
    async query(sql, params) {
      calls.push({ sql, params });
      return { rows, rowCount };
    },
  };
}

test("a provider can hide an active (in-progress) job", async () => {
  const db = fakeClient({ rowCount: 1 });

  assert.equal(await hideJobForProvider(42, 7, db), true);
  assert.equal(db.calls.length, 1);

  const { sql, params } = db.calls[0];
  assert.match(sql, /status IN \('accepted', 'assigned', 'in_progress', 'completed'\)/);
  assert.match(sql, /provider_deleted_at IS NULL/);
  assert.deepEqual(params, [42, 7]);
});

test("a job not assigned to the provider cannot be hidden", async () => {
  const db = fakeClient({ rowCount: 0 });
  assert.equal(await hideJobForProvider(42, 99, db), false);
});

test("provider stats ignore jobs hidden from the dashboard", async () => {
  const db = fakeClient({
    rows: [{ completed: 3, active: 2, accepted: 5, declined: 1 }],
  });

  const stats = await getProviderStats(7, db);
  assert.equal(stats.completed, 3);
  assert.equal(stats.active, 2);
  assert.match(db.calls[0].sql, /provider_deleted_at IS NULL/g);
});

test("provider nav badge ignores jobs hidden from the dashboard", async () => {
  const db = fakeClient({
    rows: [{ active_bookings: 1, active_jobs: 2, unread_messages: 0 }],
  });

  const counts = await getNavCounts(7, db);
  assert.equal(counts.activeJobs, 2);
  assert.match(db.calls[0].sql, /provider_deleted_at IS NULL/);
});
