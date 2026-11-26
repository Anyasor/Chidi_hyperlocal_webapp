/**
 * LocalPros · services/accountService.js
 * ---------------------------------------------------------------------------
 * Account settings persistence: profile updates, soft deactivation and the
 * customer's default service address.
 *
 * Card data is deliberately absent: payment methods are not stored here (see
 * the dashboard "coming soon" state).
 */
import pool from "../config/db.js";

/** True when another account already uses this email (case-insensitive). */
export async function emailTaken(email, excludeUserId = null, db = pool) {
  const { rows } = await db.query(
    `SELECT id
       FROM users
      WHERE lower(email) = lower($1)
        AND ($2::int IS NULL OR id <> $2)
      LIMIT 1`,
    [email, excludeId(excludeUserId)]
  );
  return Boolean(rows[0]);
}

/** node-postgres needs a real null for an optional int parameter. */
function excludeId(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** Apply validated profile fields and return the updated public columns. */
export async function updateProfile(userId, { firstName, lastName, email, phone }, db = pool) {
  const { rows } = await db.query(
    `UPDATE users
        SET first_name = $1,
            last_name  = $2,
            email      = $3,
            phone      = $4,
            updated_at = NOW()
      WHERE id = $5
      RETURNING id, first_name, last_name, email, phone, role`,
    [firstName, lastName, email, phone, userId]
  );
  return rows[0] || null;
}

/** Soft-delete: stamp deactivated_at once. Never hard-deletes the row. */
export async function deactivateUser(userId, db = pool) {
  const { rows } = await db.query(
    `UPDATE users
        SET deactivated_at = NOW(),
            updated_at = NOW()
      WHERE id = $1 AND deactivated_at IS NULL
      RETURNING id, deactivated_at`,
    [userId]
  );
  return rows[0] || null;
}

/**
 * Make one of the customer's own addresses the default, clearing the flag on
 * the others. Returns the address id, or null when the address is not theirs.
 */
export async function setDefaultAddress(customerId, addressId, db = pool) {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const owned = await client.query(
      `SELECT id FROM addresses WHERE id = $1 AND customer_id = $2`,
      [addressId, customerId]
    );
    if (!owned.rows[0]) {
      await client.query("ROLLBACK");
      return null;
    }
    await client.query(
      `UPDATE addresses SET is_default = false WHERE customer_id = $1`,
      [customerId]
    );
    await client.query(
      `UPDATE addresses SET is_default = true, updated_at = NOW() WHERE id = $1`,
      [addressId]
    );
    await client.query("COMMIT");
    return owned.rows[0].id;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
