/**
 * LocalPros · services/jobMessageService.js
 * ---------------------------------------------------------------------------
 * Job-scoped message helpers for the dashboard chat widget.
 *
 * Authorization rule: a thread is visible only to the job's customer or its
 * currently assigned provider. We deliberately key everything by `jobId`
 * (not by conversation id) so the public API cannot be used to probe someone
 * else's conversation.
 *
 * All queries are parameterized and reuse the existing conversations/messages
 * tables — no parallel message store is introduced.
 */
import pool from "../config/db.js";
import {
  ensureConversation,
  getMessages,
  addMessage,
  MAX_MESSAGE,
} from "./conversationService.js";

const dbOf = (client) => client || pool;

/** Job row only when `userId` is one of its two participants. */
export async function getJobForParticipant(jobId, userId, client = null) {
  const result = await dbOf(client).query(
    `SELECT id, customer_id, provider_id, title, status
       FROM jobs
      WHERE id = $1
        AND (customer_id = $2 OR provider_id = $2)`,
    [jobId, userId]
  );
  return result.rows[0] || null;
}

/**
 * Full thread for a job the user is allowed to see.
 * Returns null for a missing job OR a non-participant (same 404 to the client).
 */
export async function getJobThreadForUser(jobId, userId, client = null) {
  const db = dbOf(client);
  const job = await getJobForParticipant(jobId, userId, db);
  if (!job) return null;

  const conversationResult = await db.query(
    `SELECT id, booking_id, customer_id, provider_id
       FROM conversations
      WHERE booking_id = $1`,
    [jobId]
  );
  const conversation = conversationResult.rows[0] || null;
  const messages = conversation ? await getMessages(conversation.id, 500, db) : [];

  const peerId =
    Number(job.customer_id) === Number(userId) ? job.provider_id : job.customer_id;
  let peer = null;
  if (peerId != null) {
    const peerResult = await db.query(
      `SELECT id, first_name, last_name, phone FROM users WHERE id = $1`,
      [peerId]
    );
    peer = peerResult.rows[0] || null;
  }

  return { job, conversation, peer, messages };
}

/**
 * Persist a message in one transaction. Returns a discriminated result so the
 * controller can map 404 / 409 / 400 / 201 without throwing for expected cases.
 */
export async function postJobMessageForUser(jobId, userId, body, dbPool = null) {
  const connection = await (dbPool || pool).connect();
  try {
    await connection.query("BEGIN");

    const job = await getJobForParticipant(jobId, userId, connection);
    if (!job) {
      await connection.query("ROLLBACK");
      return { status: 404 };
    }
    if (!job.provider_id) {
      await connection.query("ROLLBACK");
      return { status: 409 };
    }

    const conversation = await ensureConversation(connection, jobId);
    const message = await addMessage(connection, conversation.id, userId, body);
    await connection.query("COMMIT");

    return {
      status: 201,
      job,
      conversation,
      message,
      participants: [job.customer_id, job.provider_id].filter(Boolean),
    };
  } catch (error) {
    await connection.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    connection.release();
  }
}

export { MAX_MESSAGE };
