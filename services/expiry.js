/**
 * LocalPros · services/expiry.js
 * ---------------------------------------------------------------------------
 * Time-based housekeeping, with ZERO new dependencies.
 *
 *   • expireStaleQuotes — pending quotes whose `expires_at` has passed
 *                         become `expired`.
 *   • expireStaleJobs   — pending jobs nobody accepted within a configured
 *                         age become `canceled` (each write also lands in
 *                         `job_status_events`, keeping the timeline in sync).
 *
 * Both sweeps are IDEMPOTENT: they only touch rows still in the state they
 * are leaving, so running them twice (or concurrently) is safe. Each sweep is
 * a single SQL statement (the job sweep uses a data-modifying CTE), so it is
 * atomic without an explicit transaction.
 *
 * `client` accepts a pg.Pool (default: the shared app pool) or a checked-out
 * client — handy for pointing tests at an isolated database.
 *
 * The interval runner is wired up in server.js and is disabled automatically
 * under NODE_ENV=test (and when EXPIRY_SCHEDULER=off).
 */
import pool from "../config/db.js";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Password reset tokens are deleted after this many days (see migration). */
export const PASSWORD_RESET_RETENTION_DAYS = 7;
const PASSWORD_RESET_CLEANUP_BATCH = 500;
const PASSWORD_RESET_CLEANUP_MAX_BATCHES = 100;

/** How long a pending job may sit unclaimed before it is auto-canceled. */
function jobExpiryDays(override) {
  const raw = override ?? process.env.JOB_EXPIRY_DAYS ?? 0;
  const days = Number(raw);
  return Number.isFinite(days) && days > 0 ? days : 0;
}

/**
 * Expire every pending quote whose expiry has passed.
 * @returns {Promise<{expired: number, quoteIds: number[]}>}
 */
export async function expireStaleQuotes({ now = new Date(), client = pool } = {}) {
  const result = await client.query(
    `UPDATE quotes
        SET status = 'expired', updated_at = NOW()
      WHERE status = 'pending'
        AND expires_at IS NOT NULL
        AND expires_at <= $1
      RETURNING id`,
    [now]
  );
  return { expired: result.rowCount, quoteIds: result.rows.map((r) => r.id) };
}

/**
 * Cancel pending jobs older than `olderThanDays` (defaults to
 * JOB_EXPIRY_DAYS; when that is unset/0 the sweep is a no-op so it is opt-in).
 * Writes one `pending -> canceled` admin event per job, atomically.
 * @returns {Promise<{expired: number, jobIds: number[]}>}
 */
export async function expireStaleJobs({
  now = new Date(),
  olderThanDays,
  client = pool,
  note,
} = {}) {
  const days = jobExpiryDays(olderThanDays);
  if (!days) return { expired: 0, jobIds: [] };

  const cutoff = new Date(now.getTime() - days * DAY_MS);
  const reason = note ?? `Expired: no provider accepted within ${days} day(s)`;

  const result = await client.query(
    `WITH canceled AS (
       UPDATE jobs
          SET status = 'canceled', updated_at = NOW()
        WHERE status = 'pending'
          AND created_at <= $1
        RETURNING id
     )
     INSERT INTO job_status_events
       (job_id, from_status, to_status, actor_role, note)
     SELECT id, 'pending', 'canceled', 'admin', $2 FROM canceled
     RETURNING job_id`,
    [cutoff, reason]
  );

  return { expired: result.rowCount, jobIds: result.rows.map((r) => r.job_id) };
}

/**
 * Delete password reset tokens older than `olderThanDays` (default 7).
 * Batched (LIMIT per statement) so a large backlog never locks the table for
 * long, and idempotent — a second run simply finds nothing older.
 * @returns {Promise<{deleted: number}>}
 */
export async function cleanupPasswordResetTokens({
  now = new Date(),
  olderThanDays = PASSWORD_RESET_RETENTION_DAYS,
  batchSize = PASSWORD_RESET_CLEANUP_BATCH,
  client = pool,
} = {}) {
  const days = Number(olderThanDays);
  if (!Number.isFinite(days) || days <= 0) return { deleted: 0 };

  const cutoff = new Date(now.getTime() - days * DAY_MS);
  const limit = Number(batchSize) > 0 ? Number(batchSize) : PASSWORD_RESET_CLEANUP_BATCH;

  let deleted = 0;
  for (let batch = 0; batch < PASSWORD_RESET_CLEANUP_MAX_BATCHES; batch += 1) {
    const result = await client.query(
      `DELETE FROM password_reset_tokens
        WHERE id IN (
          SELECT id FROM password_reset_tokens
           WHERE created_at < $1
           ORDER BY id
           LIMIT $2
        )
        RETURNING id`,
      [cutoff, limit]
    );
    deleted += result.rowCount;
    if (result.rowCount < limit) break; // last, partial batch
  }
  return { deleted };
}

/**
 * Run the sweeps: quotes, stale pending jobs, and expired password reset tokens.
 * @returns {Promise<{quotes: object, jobs: object, tokens: object}>}
 */
export async function runExpirySweep({ now = new Date(), olderThanDays, client = pool } = {}) {
  const quotes = await expireStaleQuotes({ now, client });
  const jobs = await expireStaleJobs({ now, olderThanDays, client });
  const tokens = await cleanupPasswordResetTokens({ now, client });
  return { quotes, jobs, tokens };
}

/**
 * Start the single-flight interval runner. Returns `{ stop }`, or `null` when
 * disabled (test env / EXPIRY_SCHEDULER=off / non-positive interval).
 */
export function startExpiryScheduler({ intervalMs, client = pool, logger = console } = {}) {
  if (process.env.NODE_ENV === "test") return null;
  if (String(process.env.EXPIRY_SCHEDULER || "").toLowerCase() === "off") return null;

  const ms = Number(intervalMs ?? process.env.EXPIRY_SWEEP_MS ?? 60_000);
  if (!Number.isFinite(ms) || ms <= 0) return null;

  let running = false;

  async function tick() {
    if (running) return; // single-flight: skip if the previous sweep is slow
    running = true;
    try {
      const summary = await runExpirySweep({ client });
      const total =
        summary.quotes.expired + summary.jobs.expired + summary.tokens.deleted;
      if (total > 0) {
        logger.info?.(
          `[expiry] quotes=${summary.quotes.expired} jobs=${summary.jobs.expired} tokens=${summary.tokens.deleted}`
        );
      }
    } catch (error) {
      logger.error?.("[expiry] sweep failed:", error.message);
    } finally {
      running = false;
    }
  }

  const timer = setInterval(tick, ms);
  if (typeof timer.unref === "function") timer.unref(); // never hold the process open

  return { stop: () => clearInterval(timer) };
}
