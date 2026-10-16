/**
 * LocalPros · services/passwordReset.js
 * ---------------------------------------------------------------------------
 * The token half of the forgot-password flow.
 *
 * Security properties enforced here:
 *   • Tokens are 32 random bytes, base64url-encoded. The raw token is returned
 *     to the caller exactly once (to put in the email) and NEVER stored.
 *   • Only the SHA-256 hex digest (token_hash) is persisted.
 *   • A token is valid only while it is unused AND unexpired. Comparisons in
 *     code use crypto.timingSafeEqual.
 *   • Requesting a new token invalidates every earlier unused token for that
 *     user, and there is a per-account cap of 3 requests per hour.
 *
 * The DB calls accept a `client` (pg.Pool default, or a checked-out client) so
 * tests can point them at an isolated database.
 */
import crypto from "node:crypto";
import pool from "../config/db.js";

export const TOKEN_BYTES = 32;
export const DEFAULT_TTL_MINUTES = 30;
export const MAX_TTL_MINUTES = 120;
export const MAX_ACTIVE_REQUESTS_PER_HOUR = 3;
export const USER_AGENT_MAX_LENGTH = 300;

/* ------------------------------------------------------------------- token */

/** A fresh, unguessable URL-safe token (43 chars for 32 bytes). */
export function generateToken() {
  return crypto.randomBytes(TOKEN_BYTES).toString("base64url");
}

/** SHA-256 hex (64 chars) of a raw token — the only form we persist. */
export function hashToken(rawToken) {
  return crypto.createHash("sha256").update(String(rawToken)).digest("hex");
}

/**
 * Constant-time comparison of two strings (used where we compare in code).
 * Length differences short-circuit (they are not secret).
 */
export function safeEqual(a, b) {
  const bufA = Buffer.from(String(a), "utf8");
  const bufB = Buffer.from(String(b), "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Effective token lifetime in minutes: PASSWORD_RESET_TTL_MINUTES clamped to
 * 1..120 (default 30). Anything invalid falls back to the default.
 */
export function resetTtlMinutes() {
  const raw = Number(process.env.PASSWORD_RESET_TTL_MINUTES);
  if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_TTL_MINUTES;
  return Math.min(Math.floor(raw), MAX_TTL_MINUTES);
}

/** Truncate a user-agent header to the column width (null-safe). */
export function truncateUserAgent(userAgent) {
  if (userAgent == null) return null;
  return String(userAgent).slice(0, USER_AGENT_MAX_LENGTH);
}

/* -------------------------------------------------------------- transaction */

/** Run `fn(db)` in a transaction. `client` may be a Pool or a checked-out client. */
async function withTransaction(client, fn) {
  const isPool = typeof client.release !== "function";
  const db = isPool ? await client.connect() : client;
  try {
    await db.query("BEGIN");
    const result = await fn(db);
    await db.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await db.query("ROLLBACK");
    } catch {
      /* ignore rollback failures */
    }
    throw error;
  } finally {
    if (isPool) db.release();
  }
}

/* -------------------------------------------------------------------- issue */

/**
 * Issue a reset token for a user.
 *
 * @returns {Promise<{token: string|null, expiresAt: Date|null, capped: boolean}>}
 *   `token` is null and `capped` true when the account already made
 *   MAX_ACTIVE_REQUESTS_PER_HOUR requests in the last hour (caller must still
 *   return the same generic response).
 */
export async function createResetToken({
  userId,
  ip = null,
  userAgent = null,
  now = new Date(),
  ttlMinutes = resetTtlMinutes(),
  client = pool,
} = {}) {
  if (!userId) throw new Error("createResetToken requires userId");

  const since = new Date(now.getTime() - 60 * 60 * 1000);

  return withTransaction(client, async (db) => {
    const recent = await db.query(
      `SELECT count(*)::int AS n
         FROM password_reset_tokens
        WHERE user_id = $1 AND created_at > $2`,
      [userId, since]
    );
    if (recent.rows[0].n >= MAX_ACTIVE_REQUESTS_PER_HOUR) {
      return { token: null, expiresAt: null, capped: true };
    }

    // Invalidate every earlier unused token for this user (single-use forever).
    await db.query(
      `UPDATE password_reset_tokens SET used_at = $2
        WHERE user_id = $1 AND used_at IS NULL`,
      [userId, now]
    );

    const token = generateToken();
    const expiresAt = new Date(now.getTime() + ttlMinutes * 60 * 1000);
    await db.query(
      `INSERT INTO password_reset_tokens
         (user_id, token_hash, created_at, expires_at, requested_ip, user_agent)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [userId, hashToken(token), now, expiresAt, ip, truncateUserAgent(userAgent)]
    );

    return { token, expiresAt, capped: false };
  });
}

/* ----------------------------------------------------------------- validate */

/**
 * Look up a raw token WITHOUT consuming it. Returns the row when the token is
 * unused and unexpired, otherwise null. Used by GET /reset-password.
 *
 * @returns {Promise<{id: number, user_id: number, expires_at: Date}|null>}
 */
export async function findTokenByRaw(rawToken, { now = new Date(), client = pool } = {}) {
  if (!rawToken) return null;
  const hash = hashToken(rawToken);

  const result = await client.query(
    `SELECT id, user_id, token_hash, expires_at, used_at
       FROM password_reset_tokens
      WHERE token_hash = $1`,
    [hash]
  );
  const row = result.rows[0];
  if (!row) return null;
  // Defence in depth: the indexed lookup matched, re-check in constant time.
  if (!safeEqual(row.token_hash, hash)) return null;
  if (row.used_at) return null;
  if (new Date(row.expires_at).getTime() <= now.getTime()) return null;

  return { id: row.id, user_id: row.user_id, expires_at: row.expires_at };
}

/** True when a raw token is currently valid (unused + unexpired). */
export async function isTokenValid(rawToken, options = {}) {
  return (await findTokenByRaw(rawToken, options)) !== null;
}
