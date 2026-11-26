/**
 * LocalPros · services/conversationService.js
 * ---------------------------------------------------------------------------
 * Conversation + message persistence for the in-app messenger.
 *
 * One conversation per booking (`conversations.booking_id` is UNIQUE). A
 * conversation only exists once a provider is attached to the job.
 *
 * Every query is parameterized. The read/write helpers accept an optional
 * `client` (default: the shared pool) so callers can run them inside their own
 * transaction and so integration tests can point at an isolated database.
 */
import pool from "../config/db.js";

const MAX_MESSAGE = 5000;

/** Resolve a caller-supplied client (pool or transaction) to the default pool. */
const withClient = (client) => client || pool;

/**
 * Idempotently create the conversation for a job that already has a provider.
 * Safe to call repeatedly (INSERT ... ON CONFLICT DO NOTHING).
 *
 * @param {import("pg").PoolClient|import("pg").Pool|null} client  transaction/pool (default: shared pool)
 * @param {number} jobId
 * @returns {Promise<{id:number, booking_id:number, customer_id:number, provider_id:number}>}
 */
export async function ensureConversation(client, jobId) {
  const db = withClient(client);

  const inserted = await db.query(
    `INSERT INTO conversations (booking_id, customer_id, provider_id)
     SELECT j.id, j.customer_id, j.provider_id
       FROM jobs j
      WHERE j.id = $1 AND j.provider_id IS NOT NULL
     ON CONFLICT (booking_id) DO NOTHING
     RETURNING id, booking_id, customer_id, provider_id`,
    [jobId]
  );
  if (inserted.rowCount > 0) return inserted.rows[0];

  // Already existed (or the job has no provider / does not exist).
  const existing = await db.query(
    `SELECT id, booking_id, customer_id, provider_id
       FROM conversations
      WHERE booking_id = $1`,
    [jobId]
  );
  if (existing.rowCount > 0) return existing.rows[0];

  const error = new Error(
    `Cannot create a conversation for job ${jobId}: job missing or no provider attached.`
  );
  error.status = 409;
  throw error;
}

/**
 * Fetch a conversation only when `userId` is one of its two participants.
 * Returns null otherwise — callers translate that into a 404.
 */
export async function getConversationForUser(conversationId, userId, client = null) {
  const result = await withClient(client).query(
    `SELECT c.id, c.booking_id, c.customer_id, c.provider_id, c.created_at, c.last_message_at
       FROM conversations c
      WHERE c.id = $1
        AND (c.customer_id = $2 OR c.provider_id = $2)`,
    [conversationId, userId]
  );
  return result.rows[0] || null;
}

/**
 * Every conversation the user participates in, newest activity first, with the
 * peer's name, last message preview and per-conversation unread count.
 * Two correlated subqueries per row (no N+1) plus one grouped unread count.
 */
export async function listConversationsForUser(userId, limit = 50, client = null) {
  const result = await withClient(client).query(
    `SELECT
       c.id AS conversation_id,
       c.booking_id,
       c.customer_id,
       c.provider_id,
       c.last_message_at,
       j.id AS job_id,
       j.title AS job_title,
       j.status AS job_status,
       j.address AS job_address,
       j.scheduled_at,
       cu.first_name AS customer_name,
       cu.last_name AS customer_last_name,
       cu.phone AS customer_phone,
       pr.first_name AS provider_name,
       pr.last_name AS provider_last_name,
       pr.phone AS provider_phone,
       (SELECT body FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_message_body,
       (SELECT sender_id FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_message_sender_id,
       (SELECT created_at FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_message_at_msg,
       COALESCE((SELECT COUNT(*)::int FROM messages m WHERE m.conversation_id = c.id AND m.read_at IS NULL AND m.sender_id != $1), 0) AS unread_count
     FROM conversations c
     JOIN jobs j ON j.id = c.booking_id
     JOIN users cu ON cu.id = c.customer_id
     JOIN users pr ON pr.id = c.provider_id
     WHERE (c.customer_id = $1 OR c.provider_id = $1)
     ORDER BY COALESCE(c.last_message_at, j.created_at) DESC, c.id DESC
     LIMIT $2`,
    [userId, limit]
  );
  return result.rows;
}

/** Conversation history, oldest first. */
export async function getMessages(conversationId, limit = 500, client = null) {
  const result = await withClient(client).query(
    `SELECT id, conversation_id, sender_id, body, created_at, read_at
       FROM messages
      WHERE conversation_id = $1
      ORDER BY created_at ASC, id ASC
      LIMIT $2`,
    [conversationId, limit]
  );
  return result.rows;
}

/**
 * Persist a message and bump `conversations.last_message_at` atomically.
 * When no transaction client is supplied, both statements run in one.
 *
 * @returns {Promise<{id:number, conversation_id:number, sender_id:number, body:string, created_at:Date, read_at:Date|null}>}
 */
export async function addMessage(client, conversationId, senderId, body) {
  const trimmed = String(body == null ? "" : body).trim();
  if (trimmed.length === 0) {
    const error = new Error("Message cannot be empty.");
    error.status = 400;
    throw error;
  }
  if (trimmed.length > MAX_MESSAGE) {
    const tooLong = new Error(`Message must be ${MAX_MESSAGE} characters or fewer.`);
    tooLong.status = 400;
    throw tooLong;
  }

  const insert = (db) =>
    db.query(
      `INSERT INTO messages (conversation_id, sender_id, body)
       VALUES ($1, $2, $3)
       RETURNING id, conversation_id, sender_id, body, created_at, read_at`,
      [conversationId, senderId, trimmed]
    );
  const touch = (db) =>
    db.query(`UPDATE conversations SET last_message_at = NOW() WHERE id = $1`, [
      conversationId,
    ]);

  // Caller supplied a transaction/client → use it directly (no nested BEGIN).
  if (client) {
    const inserted = await insert(client);
    await touch(client);
    return inserted.rows[0];
  }

  const connection = await pool.connect();
  try {
    await connection.query("BEGIN");
    const inserted = await insert(connection);
    await touch(connection);
    await connection.query("COMMIT");
    return inserted.rows[0];
  } catch (error) {
    await connection.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    connection.release();
  }
}

/** Mark every message the reader did not send as read. Returns rows affected. */
export async function markRead(conversationId, readerId, client = null) {
  const result = await withClient(client).query(
    `UPDATE messages
        SET read_at = NOW()
      WHERE conversation_id = $1
        AND sender_id != $2
        AND read_at IS NULL`,
    [conversationId, readerId]
  );
  return result.rowCount;
}

/** Total unread messages across all of the user's conversations. */
export async function getUnreadTotal(userId, client = null) {
  const result = await withClient(client).query(
    `SELECT COALESCE(SUM(unread), 0)::int AS total
       FROM (
         SELECT COUNT(*)::int AS unread
           FROM conversations c
           JOIN messages m ON m.conversation_id = c.id
          WHERE (c.customer_id = $1 OR c.provider_id = $1)
            AND m.read_at IS NULL
            AND m.sender_id != $1
          GROUP BY c.id
       ) s`,
    [userId]
  );
  return result.rows[0] ? result.rows[0].total : 0;
}

export { MAX_MESSAGE };
