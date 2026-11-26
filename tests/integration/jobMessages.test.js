/**
 * LocalPros · tests/integration/jobMessages.test.js
 * ---------------------------------------------------------------------------
 * Job-scoped chat service coverage against a real PostGIS test database.
 * Skips cleanly when no test database is reachable.
 */
import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  createTestPool,
  probeAvailability,
  setupTestDatabase,
  teardownTestDatabase,
} from "./helpers/db.mjs";
import {
  getJobThreadForUser,
  postJobMessageForUser,
} from "../../services/jobMessageService.js";
import { toWhatsAppUrl } from "../../lib/phone.js";

const availability = await probeAvailability();
const skip = availability.ok
  ? false
  : `PostGIS test database unavailable (${availability.reason}).`;

describe("job-scoped messages", { skip }, () => {
  let pool;
  let customerId;
  let providerId;
  let outsiderId;

  before(async () => {
    await setupTestDatabase();
    pool = createTestPool();
    customerId = (
      await pool.query(
        `insert into users (first_name,last_name,email,role,phone)
         values ('Ada','Obi','chat.customer@example.com','customer','08012345678')
         on conflict (email) do update set phone = excluded.phone
         returning id`
      )
    ).rows[0].id;
    providerId = (
      await pool.query(
        `insert into users (first_name,last_name,email,role,phone)
         values ('Yusuf','Musa','chat.provider@example.com','provider','08098765432')
         on conflict (email) do update set phone = excluded.phone
         returning id`
      )
    ).rows[0].id;
    outsiderId = (
      await pool.query(
        `insert into users (first_name,last_name,email,role)
         values ('Ngozi','Outsider','chat.outsider@example.com','customer')
         on conflict (email) do update set first_name = excluded.first_name
         returning id`
      )
    ).rows[0].id;
  });

  after(async () => {
    if (pool) await pool.end();
    await teardownTestDatabase();
  });

  beforeEach(async () => {
    await pool.query("delete from messages");
    await pool.query("delete from conversations");
    await pool.query("delete from jobs");
  });

  async function seedJob(withProvider = true) {
    const res = await pool.query(
      `insert into jobs (customer_id, category_id, title, status, provider_id)
       select $1, c.id, 'Chat integration job', 'accepted', $2
       from service_categories c where c.slug = 'plumbing'
       returning id`,
      [customerId, withProvider ? providerId : null]
    );
    return res.rows[0].id;
  }

  it("returns a thread only to the job's customer or provider", async () => {
    const jobId = await seedJob();
    const posted = await postJobMessageForUser(jobId, customerId, "Hello", pool);
    assert.equal(posted.status, 201);

    const asCustomer = await getJobThreadForUser(jobId, customerId, pool);
    const asProvider = await getJobThreadForUser(jobId, providerId, pool);
    const asOutsider = await getJobThreadForUser(jobId, outsiderId, pool);

    assert.equal(asCustomer.messages.length, 1);
    assert.equal(asProvider.messages[0].body, "Hello");
    assert.equal(asOutsider, null, "non-participant gets no thread");
  });

  it("exposes the peer and a normalized wa.me URL", async () => {
    const jobId = await seedJob();
    const thread = await getJobThreadForUser(jobId, customerId, pool);

    assert.equal(thread.peer.id, providerId);
    assert.equal(toWhatsAppUrl(thread.peer.phone), "https://wa.me/2348098765432");

    const providerView = await getJobThreadForUser(jobId, providerId, pool);
    assert.equal(providerView.peer.id, customerId);
    assert.equal(toWhatsAppUrl(providerView.peer.phone), "https://wa.me/2348012345678");
  });

  it("refuses posts by non-participants and jobs with no provider", async () => {
    const jobId = await seedJob();
    const outsiderPost = await postJobMessageForUser(jobId, outsiderId, "Hi", pool);
    assert.equal(outsiderPost.status, 404);

    const unassignedId = await seedJob(false);
    const unassignedPost = await postJobMessageForUser(unassignedId, customerId, "Hi", pool);
    assert.equal(unassignedPost.status, 409);
  });

  it("validates message bodies through the existing message rules", async () => {
    const jobId = await seedJob();
    await assert.rejects(
      () => postJobMessageForUser(jobId, customerId, "   ", pool),
      /empty/i
    );
  });
});
