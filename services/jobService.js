/**
 * LocalPros · services/jobService.js
 * ---------------------------------------------------------------------------
 * The ONE place a job changes status.
 *
 * Every status change must:
 *   1. be permitted by the explicit ALLOWED_TRANSITIONS table (by actor role),
 *   2. be applied with an atomic, conditional UPDATE (so two concurrent
 *      actors cannot both "win"), and
 *   3. write a matching `job_status_events` row in the SAME transaction.
 *
 * Callers should never `UPDATE jobs SET status = …` directly; use
 * transitionJob() / claimJob() so the timeline can never drift from the job.
 *
 * The `client` option accepts a pg.Pool (default: the shared app pool) so tests
 * can point the service at an isolated database.
 */
import pool from "../config/db.js";
import { ensureConversation } from "./conversationService.js";

export const JOB_STATUS = Object.freeze({
  PENDING: "pending",
  ACCEPTED: "accepted",
  ASSIGNED: "assigned",
  IN_PROGRESS: "in_progress",
  COMPLETED: "completed",
  CANCELED: "canceled",
});

/**
 * Canonical status → display label. Resolves the "Confirmed" vs
 * accepted/assigned vocabulary mismatch in ONE place:
 *   • accepted  → "Confirmed"  (the customer dashboard's existing wording)
 *   • assigned  → "Confirmed"  (legacy synonym; the live flow uses `accepted`)
 */
export const JOB_STATUS_LABELS = Object.freeze({
  pending: "Pending",
  accepted: "Confirmed",
  assigned: "Confirmed",
  in_progress: "In Progress",
  completed: "Completed",
  canceled: "Canceled",
});

/**
 * Provider milestones that are NOT status changes — the `job_status` enum has
 * no "en route"/"arrived" values. They are recorded as timeline notes so the
 * customer can see them live without inventing new job states.
 */
export const JOB_MILESTONES = Object.freeze({
  ON_MY_WAY: "on_the_way",
  ARRIVED: "arrived",
});

const MILESTONE_LABELS = Object.freeze({
  on_the_way: "En route",
  arrived: "On site",
});

/** Human label for a milestone note ("" for status-change events). */
export function milestoneLabel(note) {
  return MILESTONE_LABELS[note] || "";
}

/** Explicit transition table: from → { to → [roles allowed to do it] }. */
export const ALLOWED_TRANSITIONS = Object.freeze({
  pending: {
    accepted: ["provider"],
    canceled: ["customer", "admin"],
  },
  accepted: {
    in_progress: ["provider"],
    canceled: ["customer", "admin"],
  },
  assigned: {
    in_progress: ["provider"],
    canceled: ["customer", "admin"],
  },
  in_progress: {
    completed: ["provider", "admin"],
    canceled: ["admin"],
  },
  completed: {},
  canceled: {},
});

/** @returns {string} the display label for a status value. */
export function statusLabel(status) {
  return JOB_STATUS_LABELS[status] || String(status || "");
}

/**
 * Is `from → to` permitted for `role`?
 * @param {string} from
 * @param {string} to
 * @param {string} role
 * @returns {boolean}
 */
export function canTransition(from, to, role) {
  const targets = ALLOWED_TRANSITIONS[from];
  if (!targets || !targets[to]) return false;
  return targets[to].includes(role);
}

/* ------------------------------------------------------------------- errors */

export class JobError extends Error {
  constructor(message) {
    super(message);
    this.name = this.constructor.name;
  }
}
export class JobNotFoundError extends JobError {}
export class JobTransitionError extends JobError {}
export class JobConflictError extends JobError {}

/* ----------------------------------------------------------------- internals */

/**
 * Run `fn(db)` inside a transaction. Accepts a pg.Pool (checked out + released
 * here) or an already-checked-out client (used as-is).
 */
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

/** Append one row to the job timeline (same transaction as the status write). */
async function recordEvent(db, { jobId, fromStatus, toStatus, actorUserId, actorRole, note }) {
  await db.query(
    `INSERT INTO job_status_events
       (job_id, from_status, to_status, actor_user_id, actor_role, note)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [jobId, fromStatus, toStatus, actorUserId ?? null, actorRole ?? null, note ?? null]
  );
}

/* -------------------------------------------------------------------- public */

/**
 * Move a job to `to`, enforcing the transition table and recording the event.
 *
 * @param {object} params
 * @param {number} params.jobId
 * @param {string} params.to                 target job_status
 * @param {number} [params.actorUserId]
 * @param {string} [params.actorRole]        customer | provider | admin
 * @param {string} [params.expectedFrom]     optimistic-concurrency guard
 * @param {number} [params.expectedProviderId] ownership guard
 * @param {string} [params.note]
 * @param {import("pg").Pool} [params.client]
 * @returns {Promise<{jobId: number, from: string, to: string}>}
 */
export async function transitionJob({
  jobId,
  to,
  actorUserId = null,
  actorRole = null,
  expectedFrom = null,
  expectedProviderId,
  note = null,
  client = pool,
}) {
  if (!jobId) throw new JobError("jobId is required");
  if (!Object.values(JOB_STATUS).includes(to)) {
    throw new JobTransitionError(`Unknown target status "${to}"`);
  }

  return withTransaction(client, async (db) => {
    const current = await db.query(
      "SELECT status, provider_id FROM jobs WHERE id = $1 FOR UPDATE",
      [jobId]
    );
    if (current.rowCount === 0) throw new JobNotFoundError(`Job ${jobId} not found`);

    const from = current.rows[0].status;
    const providerId = current.rows[0].provider_id;

    if (expectedFrom && from !== expectedFrom) {
      throw new JobConflictError(`Job ${jobId} is "${from}", expected "${expectedFrom}"`);
    }
    if (!canTransition(from, to, actorRole)) {
      throw new JobTransitionError(
        `"${actorRole || "?"}" may not move job ${jobId} from "${from}" to "${to}"`
      );
    }
    if (expectedProviderId != null && providerId !== expectedProviderId) {
      throw new JobTransitionError(`Job ${jobId} is not assigned to provider ${expectedProviderId}`);
    }

    // Conditional update: only succeeds if the status is still what we read.
    const updated = await db.query(
      `UPDATE jobs
          SET status = $2::job_status,
              updated_at = NOW(),
              completed_at = CASE
                WHEN $2::job_status = 'completed' THEN NOW()
                ELSE completed_at
              END
        WHERE id = $1 AND status = $3::job_status
        RETURNING id`,
      [jobId, to, from]
    );
    if (updated.rowCount === 0) {
      throw new JobConflictError(`Job ${jobId} changed concurrently; please retry`);
    }

    await recordEvent(db, { jobId, fromStatus: from, toStatus: to, actorUserId, actorRole, note });

    // Auto-create the conversation once a provider is attached (same
    // transaction, idempotent) — no pre-assignment chat threads.
    if ((to === JOB_STATUS.ACCEPTED || to === JOB_STATUS.ASSIGNED) && current.rows[0].provider_id) {
      await ensureConversation(db, jobId);
    }
    return { jobId, from, to };
  });
}

/**
 * Atomically claim a pending, unassigned job for a provider (pending → accepted).
 * The conditional UPDATE guarantees exactly one provider wins a race.
 *
 * @param {object} params
 * @param {number} params.jobId
 * @param {number} params.providerId
 * @param {number} [params.actorUserId]  defaults to providerId
 * @param {string} [params.note]
 * @param {import("pg").Pool} [params.client]
 * @returns {Promise<{jobId: number, providerId: number, from: string, to: string}>}
 */
export async function claimJob({
  jobId,
  providerId,
  actorUserId = providerId,
  note = null,
  client = pool,
}) {
  if (!jobId || !providerId) throw new JobError("jobId and providerId are required");

  return withTransaction(client, async (db) => {
    const updated = await db.query(
      `UPDATE jobs
          SET status = 'accepted', provider_id = $2, updated_at = NOW()
        WHERE id = $1 AND status = 'pending' AND provider_id IS NULL
        RETURNING id`,
      [jobId, providerId]
    );

    if (updated.rowCount === 0) {
      const exists = await db.query("SELECT status FROM jobs WHERE id = $1", [jobId]);
      if (exists.rowCount === 0) throw new JobNotFoundError(`Job ${jobId} not found`);
      throw new JobConflictError(`Job ${jobId} is no longer available to claim`);
    }

    await recordEvent(db, {
      jobId,
      fromStatus: JOB_STATUS.PENDING,
      toStatus: JOB_STATUS.ACCEPTED,
      actorUserId,
      actorRole: "provider",
      note,
    });
    // Same transaction: the job cannot become "accepted" without its thread.
    await ensureConversation(db, jobId);
    return { jobId, providerId, from: JOB_STATUS.PENDING, to: JOB_STATUS.ACCEPTED };
  });
}

/**
 * Record a provider milestone ("on my way" / "arrived") on the timeline WITHOUT
 * changing the job status. The event is written as from==to so the timeline
 * stays append-only and the job's status is untouched.
 *
 * @param {object} params
 * @param {number} params.jobId
 * @param {'on_the_way'|'arrived'} params.note
 * @param {number} [params.actorUserId]
 * @param {string} [params.actorRole]
 * @param {import("pg").Pool} [params.client]
 * @returns {Promise<{jobId: number, status: string, note: string}>}
 */
export async function recordJobNote({
  jobId,
  note,
  actorUserId = null,
  actorRole = "provider",
  client = pool,
}) {
  if (!jobId) throw new JobError("jobId is required");
  if (!Object.values(JOB_MILESTONES).includes(note)) {
    throw new JobTransitionError(`Unknown milestone "${note}"`);
  }

  return withTransaction(client, async (db) => {
    const current = await db.query(
      "SELECT status, provider_id FROM jobs WHERE id = $1 FOR UPDATE",
      [jobId]
    );
    if (current.rowCount === 0) throw new JobNotFoundError(`Job ${jobId} not found`);

    const status = current.rows[0].status;
    if (!["accepted", "assigned", "in_progress"].includes(status)) {
      throw new JobTransitionError(
        `Job ${jobId} is "${status}" — milestones only apply to an active job`
      );
    }

    await recordEvent(db, {
      jobId,
      fromStatus: status,
      toStatus: status,
      actorUserId,
      actorRole,
      note,
    });
    return { jobId, status, note };
  });
}
