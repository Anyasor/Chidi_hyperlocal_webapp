/**
 * LocalPros · services/callService.js
 * ---------------------------------------------------------------------------
 * PostgreSQL authorization + audit helpers for in-app voice/video calls.
 *
 * Call signaling never trusts client-supplied identities: every event resolves
 * the booking first and confirms BOTH users are that booking's customer and
 * assigned provider while the job is still active.
 */
import pool from "../config/db.js";

/** Jobs in one of these states may start a call. */
export const CALLABLE_STATUSES = ["accepted", "assigned", "in_progress"];

const dbOf = (client) => client || pool;

/** Only the two supported call types are accepted from the client. */
export function normalizeCallType(value) {
  const type = String(value == null ? "" : value).toLowerCase();
  return type === "voice" || type === "video" ? type : null;
}

/**
 * Return the job only when `userId` and `peerId` are its customer/provider pair
 * and the booking is active. Returns null for every other case (same 404-style
 * silence the HTTP chat API uses).
 */
export async function getCallableBooking(bookingId, userId, peerId, client = null) {
  const result = await dbOf(client).query(
    `SELECT j.id, j.customer_id, j.provider_id, j.status::text AS status, j.title
       FROM jobs j
      WHERE j.id = $1
        AND j.status::text = ANY($2::text[])
        AND (
          (j.customer_id = $3 AND j.provider_id = $4)
          OR (j.provider_id = $3 AND j.customer_id = $4)
        )`,
    [bookingId, CALLABLE_STATUSES, userId, peerId]
  );
  return result.rows[0] || null;
}

/** Display name used in the incoming-call alert. */
export async function getCallerName(userId, client = null) {
  const result = await dbOf(client).query(
    `SELECT first_name, last_name FROM users WHERE id = $1`,
    [userId]
  );
  const row = result.rows[0];
  if (!row) return "LocalPros member";
  return `${row.first_name || ""} ${row.last_name || ""}`.trim() || "LocalPros member";
}

/**
 * Append one state change to the call audit log. `ended` sets ended_at too.
 * Statuses: initiated, accepted, declined, missed, completed.
 */
export async function logCallEvent(
  { bookingId, callerId, receiverId, callType, status, ended = false },
  client = null
) {
  const result = await dbOf(client).query(
    `INSERT INTO call_logs
       (booking_id, caller_id, receiver_id, call_type, status, started_at, ended_at)
     VALUES ($1, $2, $3, $4, $5, NOW(), CASE WHEN $6 THEN NOW() ELSE NULL END)
     RETURNING id, status, started_at, ended_at`,
    [bookingId, callerId, receiverId, callType, status, ended]
  );
  return result.rows[0] || null;
}

/** Most recent still-ringing row, used to reject stray accept/decline events. */
export async function getRingingCall(bookingId, callerId, receiverId, client = null) {
  const result = await dbOf(client).query(
    `SELECT id, call_type FROM call_logs
      WHERE booking_id = $1 AND caller_id = $2 AND receiver_id = $3
        AND status = 'initiated'
      ORDER BY id DESC
      LIMIT 1`,
    [bookingId, callerId, receiverId]
  );
  return result.rows[0] || null;
}

/** Most recent call between a booking's two participants, in either direction. */
export async function getLatestCallBetween(bookingId, userId, peerId, client = null) {
  const result = await dbOf(client).query(
    `SELECT id, caller_id, receiver_id, call_type, status
       FROM call_logs
      WHERE booking_id = $1
        AND (
          (caller_id = $2 AND receiver_id = $3)
          OR (caller_id = $3 AND receiver_id = $2)
        )
      ORDER BY id DESC
      LIMIT 1`,
    [bookingId, userId, peerId]
  );
  return result.rows[0] || null;
}
