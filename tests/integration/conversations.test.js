/**
 * LocalPros · tests/integration/conversations.test.js
 * ---------------------------------------------------------------------------
 * Integration coverage for the messaging slice against a real PostGIS DB:
 *   * one conversation per booking, created idempotently
 *   * created inside the SAME transaction as the provider being attached
 *     (both the claimJob and transitionJob paths)
 *   * membership authorization (getConversationForUser)
 *   * unread counts + mark-read
 *   * message validation (empty / too long)
 *   * ordering by last activity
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
  ensureConversation,
  getConversationForUser,
  listConversationsForUser,
  getMessages,
  addMessage,
  markRead,
  getUnreadTotal,
  MAX_MESSAGE,
} from "../../services/conversationService.js";
import { claimJob, transitionJob } from "../../services/jobService.js";

const availability = await probeAvailability();
const skip = availability.ok
  ? false
  : `PostGIS test database unavailable (${availability.reason}).`;

describe("conversations + messages", { skip }, () => {
  let pool;
  let customerId;
  let providerA;
  let providerB;
  let outsiderId;

  before(async () => {
    await setupTestDatabase();
    pool = createTestPool();

    customerId = (await pool.query("select id from users where email='ada@example.com'")).rows[0].id;
    providerA = (await pool.query("select id from users where email='yusuf@example.com'")).rows[0].id;
    providerB = (
      await pool.query(
        `insert into users (first_name, last_name, email, role)
         values ('Bola','Second','bola.provider@example.com','provider')
         on conflict (email) do update set first_name = excluded.first_name
         returning id`
      )
    ).rows[0].id;
    outsiderId = (
      await pool.query(
        `insert into users (first_name, last_name, email, role)
         values ('Ngozi','Outsider','ngozi.outsider@example.com','customer')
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
    // Time ordering between rows is asserted below, so start each test clean.
    await pool.query("delete from messages");
    await pool.query("delete from conversations");
    await pool.query("delete from jobs");
  });

  /** Insert a pending job (optionally with a provider attached). */
  async function seedJob({ providerId = null } = {}) {
    const res = await pool.query(
      `insert into jobs (customer_id, category_id, title, status, provider_id)
       select $1, c.id, 'Convo-test job ' || floor(random() * 1000000)::int, 'pending', $2
       from service_categories c where c.slug = 'plumbing'
       returning id`,
      [customerId, providerId]
    );
    return res.rows[0].id;
  }

  const conversationCount = async (jobId) =>
    Number((await pool.query("select count(*)::int as n from conversations where booking_id=$1", [jobId])).rows[0].n);

  it("ensureConversation is idempotent — one row per booking", async () => {
    const jobId = await seedJob({ providerId: providerA });

    const first = await ensureConversation(pool, jobId);
    const second = await ensureConversation(pool, jobId);

    assert.equal(first.id, second.id, "second call returns the same conversation");
    assert.equal(first.booking_id, jobId);
    assert.equal(first.customer_id, customerId);
    assert.equal(first.provider_id, providerA);
    assert.equal(await conversationCount(jobId), 1);
  });

  it("ensureConversation refuses a job with no provider attached", async () => {
    const jobId = await seedJob();
    await assert.rejects(() => ensureConversation(pool, jobId), /no provider attached/i);
    assert.equal(await conversationCount(jobId), 0);
  });

  it("claimJob creates the conversation in the same transaction", async () => {
    const jobId = await seedJob();
    await claimJob({ jobId, providerId: providerA, client: pool });

    assert.equal(await conversationCount(jobId), 1);
    const convo = (await pool.query("select * from conversations where booking_id=$1", [jobId])).rows[0];
    assert.equal(convo.customer_id, customerId);
    assert.equal(convo.provider_id, providerA);
  });

  it("transitionJob to accepted after a provider is attached creates the conversation", async () => {
    // Simulates the quote-accept path: provider attached, then status moves.
    const jobId = await seedJob({ providerId: providerA });
    await transitionJob({
      jobId,
      to: "accepted",
      actorRole: "provider",
      actorUserId: providerA,
      client: pool,
    });

    assert.equal(await conversationCount(jobId), 1);
  });

  it("a rolling back claim leaves no conversation behind (same transaction)", async () => {
    const jobId = await seedJob();
    await claimJob({ jobId, providerId: providerA, client: pool });

    // A second claim on the now-taken job must fail and must not add a thread.
    await assert.rejects(() => claimJob({ jobId, providerId: providerB, client: pool }));
    assert.equal(await conversationCount(jobId), 1);
  });

  it("only the two participants can read a conversation", async () => {
    const jobId = await seedJob({ providerId: providerA });
    const convo = await ensureConversation(pool, jobId);

    assert.ok(await getConversationForUser(convo.id, customerId, pool), "customer can read");
    assert.ok(await getConversationForUser(convo.id, providerA, pool), "provider can read");
    assert.equal(await getConversationForUser(convo.id, outsiderId, pool), null, "outsider cannot");
    assert.equal(await getConversationForUser(convo.id, providerB, pool), null, "other provider cannot");
  });

  it("validates message bodies (empty and over the limit)", async () => {
    const jobId = await seedJob({ providerId: providerA });
    const convo = await ensureConversation(pool, jobId);

    await assert.rejects(() => addMessage(pool, convo.id, customerId, "   "), /Invalid message body|empty/i);
    await assert.rejects(
      () => addMessage(pool, convo.id, customerId, "x".repeat(MAX_MESSAGE + 1)),
      /Invalid message body|5000|fewer/i
    );

    const ok = await addMessage(pool, convo.id, customerId, "  Hello there  ");
    assert.equal(ok.body, "Hello there", "stored trimmed");
    assert.equal(await getMessages(convo.id, 10, pool).then((r) => r.length), 1);
  });

  it("addMessage touches conversations.last_message_at", async () => {
    const jobId = await seedJob({ providerId: providerA });
    const convo = await ensureConversation(pool, jobId);

    await addMessage(pool, convo.id, customerId, "first");
    const row = (await pool.query("select last_message_at from conversations where id=$1", [convo.id])).rows[0];
    assert.ok(row.last_message_at instanceof Date, "last_message_at is set");
  });

  it("unread counts ignore the reader's own messages and reset on markRead", async () => {
    const jobId = await seedJob({ providerId: providerA });
    const convo = await ensureConversation(pool, jobId);

    await addMessage(pool, convo.id, providerA, "on my way");
    await addMessage(pool, convo.id, providerA, "5 minutes out");
    await addMessage(pool, convo.id, customerId, "thanks!");

    assert.equal(await getUnreadTotal(customerId, pool), 2, "customer has 2 unread");
    assert.equal(await getUnreadTotal(providerA, pool), 1, "provider has 1 unread (customer's)");

    const cleared = await markRead(convo.id, customerId, pool);
    assert.equal(cleared, 2, "both provider messages marked read");
    assert.equal(await getUnreadTotal(customerId, pool), 0);
    assert.equal(await getUnreadTotal(providerA, pool), 1, "provider unaffected");
  });

  it("listConversationsForUser returns only the user's threads, newest activity first", async () => {
    const jobA = await seedJob({ providerId: providerA });
    const jobB = await seedJob({ providerId: providerB });
    const convoA = await ensureConversation(pool, jobA);
    const convoB = await ensureConversation(pool, jobB);

    // Job B gets a newer message, so it should sort first.
    await addMessage(pool, convoA.id, customerId, "older");
    await pool.query("update messages set created_at = now() - interval '1 hour' where conversation_id=$1", [convoA.id]);
    await addMessage(pool, convoB.id, customerId, "newer");

    const list = await listConversationsForUser(customerId, 50, pool);
    assert.deepEqual(
      list.map((c) => c.conversation_id),
      [convoB.id, convoA.id]
    );
    assert.ok(list.every((c) => c.provider_name), "peer name is included");
    assert.equal(list[0].last_message_sender_id, customerId, "last message sender is included");
    assert.equal(Number(list[0].unread_count), 0, "own messages are never unread");
  });

  it("getMessages returns history in chronological order", async () => {
    const jobId = await seedJob({ providerId: providerA });
    const convo = await ensureConversation(pool, jobId);

    await addMessage(pool, convo.id, customerId, "one");
    await addMessage(pool, convo.id, providerA, "two");
    await addMessage(pool, convo.id, customerId, "three");

    const history = await getMessages(convo.id, 50, pool);
    assert.deepEqual(history.map((m) => m.body), ["one", "two", "three"]);
  });
});
