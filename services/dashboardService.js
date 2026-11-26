/**
 * LocalPros · services/dashboardService.js
 * ---------------------------------------------------------------------------
 * Read-only aggregates for the dashboards: nav badge counts, favourite
 * specialists and the customer's saved addresses / profile.
 *
 * Everything here is derived from real rows — no ratings, distances or job
 * counts are invented. When the data cannot support a value it is returned as
 * null so the template can hide it instead of showing a fake number.
 */
import pool from "../config/db.js";
import { initials } from "../config/mockData.js";

/** Jobs the customer is still waiting on or that are in flight. */
const ACTIVE_STATUSES = "('pending','accepted','assigned','in_progress')";

/** How many "specialists you've booked" cards the dashboard shows. */
const FAVORITE_LIMIT = 6;

/**
 * Nav badge counts for one user, in a single round-trip.
 *
 *   activeBookings  — this customer's unfinished bookings
 *   activeJobs      — this provider's accepted/assigned/in-progress jobs
 *   unreadMessages  — messages sent by the other party that were never read
 *
 * Notifications are counted separately (getUnreadNotificationCount) so a
 * database that predates that migration cannot take the whole badge row down.
 *
 * @param {number} userId
 * @param {import('pg').Pool | import('pg').Client} [db]
 */
export async function getNavCounts(userId, db = pool) {
  const { rows } = await db.query(
    `SELECT
       (SELECT COUNT(*)::int FROM jobs
         WHERE customer_id = $1 AND status IN ${ACTIVE_STATUSES}) AS active_bookings,
       (SELECT COUNT(*)::int FROM jobs
         WHERE provider_id = $1 AND status IN ('accepted','assigned','in_progress')
           AND provider_deleted_at IS NULL) AS active_jobs,
       (SELECT COUNT(*)::int FROM messages m
          JOIN conversations c ON c.id = m.conversation_id
         WHERE (c.customer_id = $1 OR c.provider_id = $1)
           AND m.read_at IS NULL AND m.sender_id <> $1) AS unread_messages`,
    [userId]
  );
  const row = rows[0] || {};
  return {
    activeBookings: Number(row.active_bookings) || 0,
    activeJobs: Number(row.active_jobs) || 0,
    unreadMessages: Number(row.unread_messages) || 0,
  };
}

/** Unread notification count. Returns 0 when the table is not migrated yet. */
export async function getUnreadNotificationCount(userId, db = pool) {
  try {
    const { rows } = await db.query(
      `SELECT COUNT(*)::int AS n
         FROM notifications
        WHERE user_id = $1 AND read_at IS NULL`,
      [userId]
    );
    return Number(rows[0] && rows[0].n) || 0;
  } catch (error) {
    // 42P01 = undefined_table → migration not applied yet. Badge stays hidden.
    return 0;
  }
}

/** Map a provider row to the "favourite specialist" card shape. */
function toFavorite(row) {
  const name =
    [row.first_name, row.last_name].filter(Boolean).join(" ").trim() || "Specialist";
  const rating = row.rating != null && Number(row.rating) > 0 ? Number(row.rating) : null;
  const distance = row.distance_km != null ? Number(row.distance_km) : null;
  return {
    providerId: row.provider_id,
    name,
    initials: initials(name),
    rating, // null when the provider has no rating yet — never a default 5.0
    completedTogether: Number(row.completed_together) || 0,
    completedJobs: Number(row.provider_completed_jobs) || 0,
    category: row.category || null,
    distanceKm: distance, // null unless both coordinates are known
    conversationId: row.conversation_id || null,
  };
}

/**
 * Specialists this customer has at least one *completed* job with, most-booked
 * and most-recent first. Rating and distance are only returned when the data
 * actually has them.
 *
 * @param {number} customerId
 * @param {import('pg').Pool | import('pg').Client} [db]
 */
export async function listFavoriteSpecialists(customerId, db = pool) {
  const { rows } = await db.query(
    `SELECT
       p.id AS provider_id,
       p.first_name,
       p.last_name,
       p.rating,
       c.name AS category,
       t.completed_together,
       t.last_completed,
       (SELECT COUNT(*)::int FROM jobs pj
         WHERE pj.provider_id = p.id AND pj.status = 'completed') AS provider_completed_jobs,
       (SELECT cv.id FROM conversations cv
         WHERE cv.customer_id = $1 AND cv.provider_id = p.id
         ORDER BY cv.last_message_at DESC NULLS LAST, cv.id DESC
         LIMIT 1) AS conversation_id,
       CASE
         WHEN addr.lat IS NOT NULL AND addr.lng IS NOT NULL
          AND p.lat IS NOT NULL AND p.lng IS NOT NULL
         THEN ROUND((ST_Distance(
                ST_SetSRID(ST_MakePoint(addr.lng, addr.lat), 4326)::geography,
                ST_SetSRID(ST_MakePoint(p.lng, p.lat), 4326)::geography
              ) / 1000.0)::numeric, 1)
         ELSE NULL
       END AS distance_km
     FROM (
       SELECT DISTINCT ON (j.provider_id)
         j.provider_id,
         j.category_id,
         COUNT(*) OVER (PARTITION BY j.provider_id) AS completed_together,
         j.completed_at AS last_completed
       FROM jobs j
       WHERE j.customer_id = $1
         AND j.status = 'completed'
         AND j.provider_id IS NOT NULL
       ORDER BY j.provider_id, j.completed_at DESC NULLS LAST, j.id DESC
     ) t
     JOIN users p ON p.id = t.provider_id
     LEFT JOIN service_categories c ON c.id = t.category_id
     LEFT JOIN addresses addr ON addr.customer_id = $1 AND addr.is_default = true
     ORDER BY t.completed_together DESC, t.last_completed DESC NULLS LAST
     LIMIT $2`,
    [customerId, FAVORITE_LIMIT]
  );
  return rows.map(toFavorite);
}

/** The signed-in user's profile columns the settings form edits. */
export async function getUserProfile(userId, db = pool) {
  const { rows } = await db.query(
    `SELECT id, first_name, last_name, email, phone, role, created_at
       FROM users
      WHERE id = $1`,
    [userId]
  );
  return rows[0] || null;
}

/** A customer's saved addresses, default first. */
export async function listCustomerAddresses(customerId, db = pool) {
  const { rows } = await db.query(
    `SELECT id, label, address_line1, address_line2, city, state, country,
            lat, lng, is_default
       FROM addresses
      WHERE customer_id = $1
      ORDER BY is_default DESC, created_at DESC`,
    [customerId]
  );
  return rows;
}

/** "12 Aminu Kano Cres, Wuse 2" style label for the header, or null. */
export function formatAddressLabel(address) {
  if (!address) return null;
  const line = String(address.address_line1 || "").trim();
  const city = String(address.city || "").trim();
  if (line && city && line !== city) return `${line}, ${city}`;
  return line || city || null;
}
