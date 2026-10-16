/**
 * LocalPros · controllers/spatialController.js
 * Spatial queries using PostGIS to find nearby pending jobs.
 *
 * Exports: getNearbyJobs(lat, lng, radiusKm)
 */

import pool from '../config/db.js';

/**
 * Find pending jobs within radiusKm of (lat, lng).
 *
 * Filters on the generated `jobs.location geography(Point,4326)` column with
 * ST_DWithin (metres) and orders with the GiST-index-backed KNN operator `<->`.
 * Params: $1 = lat, $2 = lng, $3 = radius (metres).
 *
 * @param {number} lat - Provider latitude (WGS84)
 * @param {number} lng - Provider longitude (WGS84)
 * @param {number} radiusKm - Search radius in kilometers
 * @returns {Promise<Array>} Array of job records with distance_km (if computed)
 */
export async function getNearbyJobs(lat, lng, radiusKm = 10) {
  if (lat == null || lng == null || Number.isNaN(lat) || Number.isNaN(lng)) {
    return [];
  }

  const radiusMeters = Math.max(0, Number(radiusKm) * 1000);
  const point = `ST_SetSRID(ST_MakePoint($2, $1), 4326)::geography`;

  const sql = `
    SELECT
      j.id,
      j.title,
      j.description,
      j.status,
      j.budget_min_kobo,
      j.budget_max_kobo,
      j.address,
      j.lat,
      j.lng,
      j.category_id,
      c.name AS category_name,
      j.customer_id,
      j.created_at,
      j.scheduled_at,
      (j.location <-> ${point}) / 1000.0 AS distance_km
    FROM jobs j
    LEFT JOIN service_categories c ON c.id = j.category_id
    WHERE j.status = 'pending'
      AND j.location IS NOT NULL
      AND ST_DWithin(j.location, ${point}, $3)
    ORDER BY j.location <-> ${point} ASC, j.created_at DESC
  `;

  try {
    const result = await pool.query(sql, [lat, lng, radiusMeters]);
    return result.rows;
  } catch (error) {
    console.error('[spatialController] getNearbyJobs error:', error);
    throw error;
  }
}
