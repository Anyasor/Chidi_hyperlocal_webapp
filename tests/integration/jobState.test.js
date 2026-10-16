/**
 * LocalPros · tests/integration/jobState.test.js
 * Integration coverage for services/jobService.js against a real PostGIS DB:
 * atomic claims, the allowed-transition table, ownership/optimistic guards,
 * and "every status change writes exactly one timeline event".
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
  JOB_STATUS,
  JobConflictError,
  JobNotFoundError,
  JobTransitionError,
  claimJob,
  transitionJob,
} from "../../services/jobService.js";

const availability = await probeAvailability();
const skip = availability.ok
  ? false
  : `PostGIS test database unavailable (${availability.reason}).`;

describe("job state machine + atomic claims", { skip }, () => {
  let pool;
  let customerId;
  let providerA;
  let providerB;

  before(async () => {
    await setupTestDatabase();
    pool = createTestPool();

    customerId = (await pool.query("select id from users where email='ada@example.com'")).rows[0].id;
    providerA = (await pool.query("select id from users where email='yusuf@example.com'")).rows[0].id;
    const inserted = await pool.query(
      `insert into users (first_name, last_name, email, role)
       values ('Bola','Second','bola.provider@example.com','provider')
       on conflict (email) do update set first_name = excluded.first_name
       returning id`
    );
    providerB = inserted.rows[0].id;
  });

  after(async () => {
    if (pool) await pool.end();
    await teardownTestDatabase();
  });

  async function seedJob() {
    const res = await pool.query(
      `insert into jobs (customer_id, category_id, title, status)
       select $1, c.id, 'State-test job ' || floor(random() * 1000000)::int, 'pending'
       from service_categories c where c.slug = 'plumbing'
       returning id`,
      [customerId]
    );
    return res.rows[0].id;
  }

  async function timeline(jobId) {
    const res = await pool.query(
      `select from_status, to_status, actor_role, actor_user_id
         from job_status_events where job_id = $1 order by id`,
      [jobId]
    );
    return res.rows;
  }

  async function jobRow(jobId) {
    return (await pool.query("select status, provider_id, completed_at from jobs where id=$1", [jobId]))
      .rows[0];
  }

  it("claimJob atomically claims a pending job and logs one event", async () => {
    const jobId = await seedJob();
    const result = await claimJob({ jobId, providerId: providerA, client: pool });

    assert.deepEqual(result, {
      jobId,
      providerId: providerA,
      from: JOB_STATUS.PENDING,
      to: JOB_STATUS.ACCEPTED,
    });

    const row = await jobRow(jobId);
    assert.equal(row.status, "accepted");
    assert.equal(row.provider_id, providerA);

    const events = await timeline(jobId);
    assert.equal(events.length, 1);
    assert.equal(events[0].from_status, "pending");
    assert.equal(events[0].to_status, "accepted");
    assert.equal(events[0].actor_role, "provider");
    assert.equal(events[0].actor_user_id, providerA);
  });

  it("only one of two concurrent claims wins", async () => {
    const jobId = await seedJob();

    const results = await Promise.allSettled([
      claimJob({ jobId, providerId: providerA, client: pool }),
      claimJob({ jobId, providerId: providerB, client: pool }),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    assert.equal(fulfilled.length, 1, "exactly one claim should succeed");
    assert.equal(rejected.length, 1, "exactly one claim should fail");
    assert.ok(rejected[0].reason instanceof JobConflictError);

    const events = await timeline(jobId);
    assert.equal(events.length, 1, "only the winning claim wrote an event");
  });

  it("refuses to claim an already-claimed job", async () => {
    const jobId = await seedJob();
    await claimJob({ jobId, providerId: providerA, client: pool });
    await assert.rejects(
      claimJob({ jobId, providerId: providerB, client: pool }),
      JobConflictError
    );
  });

  it("reports a missing job", async () => {
    await assert.rejects(
      claimJob({ jobId: 999999999, providerId: providerA, client: pool }),
      JobNotFoundError
    );
  });

  it("runs the full happy path and keeps the timeline in sync", async () => {
    const jobId = await seedJob();
    await claimJob({ jobId, providerId: providerA, client: pool });

    await transitionJob({
      jobId,
      to: JOB_STATUS.IN_PROGRESS,
      actorRole: "provider",
      actorUserId: providerA,
      expectedProviderId: providerA,
      client: pool,
    });
    await transitionJob({
      jobId,
      to: JOB_STATUS.COMPLETED,
      actorRole: "provider",
      actorUserId: providerA,
      client: pool,
    });

    const row = await jobRow(jobId);
    assert.equal(row.status, "completed");
    assert.ok(row.completed_at, "completed_at should be set");

    const events = await timeline(jobId);
    assert.deepEqual(
      events.map((e) => `${e.from_status}->${e.to_status}`),
      ["pending->accepted", "accepted->in_progress", "in_progress->completed"]
    );
  });

  it("rejects transitions the role is not allowed to make", async () => {
    const jobId = await seedJob();
    await claimJob({ jobId, providerId: providerA, client: pool });

    await assert.rejects(
      transitionJob({ jobId, to: JOB_STATUS.IN_PROGRESS, actorRole: "customer", client: pool }),
      JobTransitionError
    );

    const events = await timeline(jobId);
    assert.equal(events.length, 1, "a rejected transition must not write an event");
  });

  it("rejects any transition out of a terminal state", async () => {
    const jobId = await seedJob();
    await claimJob({ jobId, providerId: providerA, client: pool });
    await transitionJob({
      jobId,
      to: JOB_STATUS.IN_PROGRESS,
      actorRole: "provider",
      client: pool,
    });
    await transitionJob({ jobId, to: JOB_STATUS.COMPLETED, actorRole: "provider", client: pool });

    await assert.rejects(
      transitionJob({ jobId, to: JOB_STATUS.CANCELED, actorRole: "admin", client: pool }),
      JobTransitionError
    );
  });

  it("enforces the optimistic expectedFrom guard", async () => {
    const jobId = await seedJob();
    await claimJob({ jobId, providerId: providerA, client: pool });

    await assert.rejects(
      transitionJob({
        jobId,
        to: JOB_STATUS.IN_PROGRESS,
        actorRole: "provider",
        expectedFrom: JOB_STATUS.PENDING,
        client: pool,
      }),
      JobConflictError
    );
  });

  it("enforces the expectedProviderId ownership guard", async () => {
    const jobId = await seedJob();
    await claimJob({ jobId, providerId: providerA, client: pool });

    await assert.rejects(
      transitionJob({
        jobId,
        to: JOB_STATUS.IN_PROGRESS,
        actorRole: "provider",
        expectedProviderId: providerB,
        client: pool,
      }),
      JobTransitionError
    );
  });
});
