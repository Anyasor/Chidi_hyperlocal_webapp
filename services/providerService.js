/**
 * LocalPros · services/providerService.js
 * ---------------------------------------------------------------------------
 * Provider-side reads and writes that power the provider dashboard:
 *
 *   • the nearby-lead feed — PostGIS ST_DWithin inside the provider's service
 *     radius, hard category match (provider_services), preferred ("Requested
 *     for you") leads surfaced first, and declined leads excluded;
 *   • the provider's service area (lat/lng + radius + offered categories);
 *   • the jobs assigned to the provider;
 *   • honest stats (no invented earnings / ratings); and
 *   • declined-lead bookkeeping.
 *
 * Every query is parameterized and accepts an optional `client` (default: the
 * shared pool) so callers can run inside their own transaction and so the
 * integration tests can point at an isolated database.
 *
 * PRIVACY: a lead exposes only the customer's FIRST NAME and an approximate
 * distance — never the address or contact details. The full address is read
 * only once the provider has accepted the job (see listActiveJobs / toSchedule).
 */
import pool from "../config/db.js";
import { timeAgo } from "../controllers/bookingHelper.js";

const withClient = (client) => client || pool;

/** Run `fn(db)` inside a transaction (pool checked out here, or client reused). */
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

/** Provider-agnostic lead projection. `distance_km` is filled per provider. */
const LEAD_COLUMNS = `
  j.id,
  j.title,
  j.description,
  j.budget_min_kobo,
  j.budget_max_kobo,
  j.created_at,
  c.name AS category_name,
  c.slug AS category_slug,
  cu.first_name AS customer_first_name,
  (j.preferred_provider_id = p.id) AS requested_for_me`;

/** Exactly the eligibility rules the feed uses, split out so they stay in sync. */
const LEAD_ELIGIBILITY = `
  j.status = 'pending'
  AND j.provider_id IS NULL
  AND j.customer_id <> p.id
  AND NOT EXISTS (
    SELECT 1 FROM job_declines d
     WHERE d.job_id = j.id AND d.provider_id = p.id
  )
  AND (
    -- Explicitly requested: always visible, even without a pin or category.
    j.preferred_provider_id = p.id
    OR (
      ps.category_id IS NOT NULL
      AND (
        -- No pin on the job (e.g. typed address only): category match is
        -- enough. The card shows "Distance unavailable" instead of dropping
        -- the lead entirely.
        j.location IS NULL
        OR (
          p.location IS NOT NULL
          AND ST_DWithin(
            j.location,
            p.location,
            (COALESCE(p.service_radius_km, 10) * 1000)::double precision
          )
        )
      )
    )
  )`;

const DISTANCE_EXPR = `
  CASE
    WHEN j.location IS NOT NULL AND p.location IS NOT NULL
    THEN ROUND((j.location <-> p.location)::numeric / 1000.0, 1)
  END AS distance_km`;

const LEADS_FOR_PROVIDER_SQL = `
  SELECT ${LEAD_COLUMNS}, ${DISTANCE_EXPR}
    FROM jobs j
    JOIN users p ON p.id = $1
    JOIN service_categories c ON c.id = j.category_id
    JOIN users cu ON cu.id = j.customer_id
    LEFT JOIN provider_services ps
      ON ps.provider_id = p.id AND ps.category_id = j.category_id
   WHERE ${LEAD_ELIGIBILITY}
   ORDER BY (j.preferred_provider_id = p.id) DESC,
            distance_km ASC NULLS LAST,
            j.created_at DESC`;

const ELIGIBLE_PROVIDERS_SQL = `
  SELECT p.id AS provider_id, ${LEAD_COLUMNS}, ${DISTANCE_EXPR}
    FROM jobs j
    JOIN users cu ON cu.id = j.customer_id
    JOIN service_categories c ON c.id = j.category_id
    JOIN users p ON p.role = 'provider' AND p.id <> j.customer_id
    LEFT JOIN provider_services ps
      ON ps.provider_id = p.id AND ps.category_id = j.category_id
   WHERE j.id = $1 AND ${LEAD_ELIGIBILITY}`;

/** Trim a long job description down to a card-sized summary. */
function summarize(text, max = 220) {
  const value = String(text || "").trim();
  if (!value) return "Details are shared once you accept.";
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;
}

/**
 * DB row → lead-card shape. Only the customer's first name and an approximate
 * distance cross this boundary — never the address.
 */
export function toLead(row) {
  const category = row.category_name || "General";
  const distance = row.distance_km != null ? Number(row.distance_km) : null;
  return {
    id: `job-${row.id}`,
    jobId: Number(row.id),
    title: row.title,
    description: summarize(row.description),
    customerFirstName: row.customer_first_name || "Customer",
    category,
    categorySlug: row.category_slug || "",
    typeLabel: `${category} job`,
    distance_km: Number.isFinite(distance) ? distance.toFixed(1) : null,
    posted: timeAgo(row.created_at),
    budgetMin: row.budget_min_kobo,
    budgetMax: row.budget_max_kobo,
    duration: "Flexible",
    requestedForYou: Boolean(row.requested_for_me),
  };
}

/* ----------------------------------------------------------------- providers */

/** The provider row the dashboard renders, or null when the id is not a provider. */
export async function getProviderProfile(providerId, client = pool) {
  const { rows } = await withClient(client).query(
    `SELECT id, first_name, last_name, email, phone, role,
            lat, lng, service_radius_km, verified, rating, created_at
       FROM users
      WHERE id = $1 AND role = 'provider'`,
    [providerId]
  );
  return rows[0] || null;
}

/** Categories this provider offers (active only), display order. */
export async function listProviderServices(providerId, client = pool) {
  const { rows } = await withClient(client).query(
    `SELECT c.id AS category_id, c.name, c.slug
       FROM provider_services ps
       JOIN service_categories c ON c.id = ps.category_id
      WHERE ps.provider_id = $1 AND c.active = true
      ORDER BY c.sort_order ASC, c.name ASC`,
    [providerId]
  );
  return rows;
}

/** Every active service category (for the setup form). */
export async function listActiveCategories(client = pool) {
  const { rows } = await withClient(client).query(
    `SELECT id, name, slug
       FROM service_categories
      WHERE active = true
      ORDER BY sort_order ASC, name ASC`
  );
  return rows;
}

/**
 * Persist the provider's service area in one transaction: coordinates + radius
 * on `users`, then replace the `provider_services` rows.
 */
export async function saveServiceArea(providerId, { lat, lng, radiusKm, categoryIds }, client = pool) {
  return withTransaction(client, async (db) => {
    await db.query(
      `UPDATE users
          SET lat = $2, lng = $3, service_radius_km = $4, updated_at = NOW()
        WHERE id = $1 AND role = 'provider'`,
      [providerId, lat, lng, radiusKm]
    );

    await db.query(`DELETE FROM provider_services WHERE provider_id = $1`, [providerId]);

    const ids = Array.isArray(categoryIds) ? categoryIds : [];
    if (ids.length) {
      await db.query(
        `INSERT INTO provider_services (provider_id, category_id)
         SELECT $1, c.id
           FROM service_categories c
          WHERE c.active = true AND c.id = ANY($2::int[])
         ON CONFLICT DO NOTHING`,
        [providerId, ids]
      );
    }
  });
}

/* --------------------------------------------------------------------- leads */

/** The leads this provider is eligible to see right now, best-match first. */
export async function listLeadsForProvider(providerId, client = pool) {
  const { rows } = await withClient(client).query(LEADS_FOR_PROVIDER_SQL, [providerId]);
  return rows.map(toLead);
}

/**
 * For a single job, every provider that should be pushed it (used for the
 * real-time `job:new` fan-out). Returns `{ provider_id, lead }` pairs.
 */
export async function listEligibleProviderLeads(jobId, client = pool) {
  const { rows } = await withClient(client).query(ELIGIBLE_PROVIDERS_SQL, [jobId]);
  return rows.map((row) => ({ provider_id: Number(row.provider_id), lead: toLead(row) }));
}

/** Record a decline. Idempotent; returns true when a new row was written. */
export async function declineJob(jobId, providerId, client = pool) {
  const result = await withClient(client).query(
    `INSERT INTO job_declines (job_id, provider_id)
     VALUES ($1, $2)
     ON CONFLICT (job_id, provider_id) DO NOTHING`,
    [jobId, providerId]
  );
  return result.rowCount > 0;
}

/* --------------------------------------------------------------- active jobs */

/**
 * Jobs this provider has accepted and is working, with the customer's name, the
 * already-created conversation and the most recent milestone note. Only here —
 * after acceptance — is the full address exposed.
 */
export async function listActiveJobs(providerId, client = pool) {
  const { rows } = await withClient(client).query(
    `SELECT
       j.id, j.title, j.address, j.scheduled_at, j.status, j.lat, j.lng,
       j.customer_id,
       c.name AS category_name,
       cu.first_name AS customer_first_name,
       cu.last_name AS customer_last_name,
       cu.phone AS customer_phone,
       conv.id AS conversation_id,
       (
         SELECT e.note FROM job_status_events e
          WHERE e.job_id = j.id AND e.note IS NOT NULL
          ORDER BY e.id DESC
          LIMIT 1
       ) AS latest_note
     FROM jobs j
     LEFT JOIN conversations conv ON conv.booking_id = j.id
     LEFT JOIN users cu ON cu.id = j.customer_id
     LEFT JOIN service_categories c ON c.id = j.category_id
     WHERE j.provider_id = $1
       AND j.status IN ('accepted', 'assigned', 'in_progress', 'completed')
       AND j.provider_deleted_at IS NULL
     ORDER BY
       (j.status = 'completed') ASC,
       j.scheduled_at NULLS LAST,
       j.created_at ASC`,
    [providerId]
  );
  return rows;
}

/**
 * Hide one of this provider's jobs from their dashboard. The job row, its
 * events and the customer's own history are preserved — only this provider's
 * view is cleared. Only the assigned provider may do this, and only for jobs
 * that actually appear in the active-jobs list.
 */
export async function hideJobForProvider(jobId, providerId, client = pool) {
  const result = await withClient(client).query(
    `UPDATE jobs
        SET provider_deleted_at = NOW(), updated_at = NOW()
      WHERE id = $1
        AND provider_id = $2
        AND status IN ('accepted', 'assigned', 'in_progress', 'completed')
        AND provider_deleted_at IS NULL`,
    [jobId, providerId]
  );
  return result.rowCount > 0;
}

/** Backwards-compatible name for older callers. */
export const hideCompletedJob = hideJobForProvider;

/* --------------------------------------------------------------------- stats */

/**
 * Honest provider stats. Nothing is invented:
 *   • completed / active are counts of real jobs;
 *   • acceptanceRate is accepted / (accepted + declined) from the timeline and
 *     declines — null when nothing has been actioned yet;
 *   • rating is intentionally NOT read from users.rating (there is no reviews
 *     table backing it) so the UI can say "not available yet".
 */
export async function getProviderStats(providerId, client = pool) {
  const { rows } = await withClient(client).query(
    `SELECT
       (SELECT COUNT(*)::int FROM jobs
         WHERE provider_id = $1 AND status = 'completed'
           AND provider_deleted_at IS NULL) AS completed,
       (SELECT COUNT(*)::int FROM jobs
         WHERE provider_id = $1 AND status IN ('accepted','assigned','in_progress')
           AND provider_deleted_at IS NULL) AS active,
       (SELECT COUNT(*)::int FROM job_status_events
         WHERE actor_user_id = $1 AND actor_role = 'provider'
           AND from_status = 'pending' AND to_status = 'accepted') AS accepted,
       (SELECT COUNT(*)::int FROM job_declines
         WHERE provider_id = $1) AS declined`,
    [providerId]
  );
  const row = rows[0] || {};
  const completed = Number(row.completed) || 0;
  const active = Number(row.active) || 0;
  const accepted = Number(row.accepted) || 0;
  const declined = Number(row.declined) || 0;
  const denominator = accepted + declined;
  return {
    completed,
    active,
    accepted,
    declined,
    acceptanceRate: denominator > 0 ? Math.round((accepted / denominator) * 100) : null,
  };
}
