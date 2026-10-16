/**
 * LocalPros · tests/integration/expiry.test.js
 * Integration coverage for services/expiry.js against a real PostGIS DB:
 * idempotent quote expiry, idempotent stale-job cancellation, the timeline
 * event written alongside a canceled job, and the aggregate sweep summary.
 */
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import {
  createTestPool,
  probeAvailability,
  setupTestDatabase,
  teardownTestDatabase,
} from "./helpers/db.mjs";
import {
  expireStaleJobs,
  expireStaleQuotes,
  runExpirySweep,
} from "../../services/expiry.js";

const availability = await probeAvailability();
const skip = availability.ok
  ? false
  : `PostGIS test database unavailable (${availability.reason}).`;

describe("expiry sweeps", { skip }, () => {
  let pool;
  let customerId;
  let providerId;

  before(async () => {
    await setupTestDatabase();
    pool = createTestPool();
    customerId = (await pool.query("select id from users where email='ada@example.com'")).rows[0].id;
    providerId = (await pool.query("select id from users where email='yusuf@example.com'")).rows[0]
      .id;
  });

  after(async () => {
    if (pool) await pool.end();
    await teardownTestDatabase();
  });

  async function seedJob({ ageDays = 0 } = {}) {
    const res = await pool.query(
      `insert into jobs (customer_id, category_id, title, status, created_at)
       select $1, c.id, 'Expiry-test job ' || floor(random() * 1000000)::int, 'pending',
              now() - ($2 || ' days')::interval
       from service_categories c where c.slug = 'plumbing'
       returning id`,
      [customerId, String(ageDays)]
    );
    return res.rows[0].id;
  }

  async function seedQuote(jobId, { status = "pending", expiresInMinutes = null } = {}) {
    const res = await pool.query(
      `insert into quotes (job_id, provider_id, amount_kobo, status, expires_at)
       values ($1, $2, 2500000, $3,
               case when $4::int is null then null else now() + ($4 || ' minutes')::interval end)
       returning id`,
      [jobId, providerId, status, expiresInMinutes]
    );
    return res.rows[0].id;
  }

  const quoteStatus = async (id) =>
    (await pool.query("select status from quotes where id=$1", [id])).rows[0].status;

  const jobStatus = async (id) =>
    (await pool.query("select status from jobs where id=$1", [id])).rows[0].status;

  it("expires only past-due pending quotes, and is idempotent", async () => {
    // The partial unique index allows only one *pending* quote per
    // (job, provider), so each case gets its own job.
    const pastDue = await seedQuote(await seedJob(), { expiresInMinutes: -60 });
    const future = await seedQuote(await seedJob(), { expiresInMinutes: 60 });
    const noExpiry = await seedQuote(await seedJob(), { expiresInMinutes: null });
    const acceptedPastDue = await seedQuote(await seedJob(), {
      status: "accepted",
      expiresInMinutes: -60,
    });

    const first = await expireStaleQuotes({ client: pool });
    assert.equal(first.expired, 1);
    assert.deepEqual(first.quoteIds, [pastDue]);

    assert.equal(await quoteStatus(pastDue), "expired");
    assert.equal(await quoteStatus(future), "pending");
    assert.equal(await quoteStatus(noExpiry), "pending");
    assert.equal(await quoteStatus(acceptedPastDue), "accepted", "non-pending rows are untouched");

    const second = await expireStaleQuotes({ client: pool });
    assert.equal(second.expired, 0, "re-running expires nothing (idempotent)");
  });

  it("frees the (job, provider) slot once a quote expires", async () => {
    const jobId = await seedJob();
    await seedQuote(jobId, { expiresInMinutes: -30 });
    await expireStaleQuotes({ client: pool });

    const reissued = await seedQuote(jobId, { expiresInMinutes: 30 });
    assert.ok(reissued > 0, "a fresh pending quote may be created after expiry");
  });

  it("cancels stale pending jobs, records a timeline event, and is idempotent", async () => {
    const stale1 = await seedJob({ ageDays: 5 });
    const stale2 = await seedJob({ ageDays: 3 });
    const fresh = await seedJob({ ageDays: 0 });

    const first = await expireStaleJobs({ olderThanDays: 1, client: pool });
    assert.equal(first.expired, 2);
    assert.deepEqual(first.jobIds.sort(), [stale1, stale2].sort());

    assert.equal(await jobStatus(stale1), "canceled");
    assert.equal(await jobStatus(stale2), "canceled");
    assert.equal(await jobStatus(fresh), "pending");

    const events = await pool.query(
      `select from_status, to_status, actor_role from job_status_events
        where job_id = $1 order by id`,
      [stale1]
    );
    assert.equal(events.rowCount, 1);
    assert.equal(events.rows[0].from_status, "pending");
    assert.equal(events.rows[0].to_status, "canceled");
    assert.equal(events.rows[0].actor_role, "admin");

    const second = await expireStaleJobs({ olderThanDays: 1, client: pool });
    assert.equal(second.expired, 0, "re-running cancels nothing (idempotent)");
  });

  it("does not cancel anything when the age threshold is unset/0", async () => {
    await seedJob({ ageDays: 10 });
    const result = await expireStaleJobs({ olderThanDays: 0, client: pool });
    assert.equal(result.expired, 0);
  });

  it("runExpirySweep reports both halves", async () => {
    const jobId = await seedJob({ ageDays: 4 });
    await seedQuote(jobId, { expiresInMinutes: -5 });

    const summary = await runExpirySweep({ olderThanDays: 1, client: pool });
    assert.equal(summary.quotes.expired, 1);
    assert.ok(summary.jobs.jobIds.includes(jobId), "the stale job was swept");
    assert.ok(summary.jobs.expired >= 1);
  });
});
