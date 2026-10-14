/**
 * LocalPros · controllers/spatialController.js
 * Spatial queries using PostGIS to find nearby pending jobs.
 *
 * Exports: getNearbyJobs(lat, lng, radiusKm)
 */

import pool from '../config/db.js';

/**
 * Find pending jobs within radiusKm of (lat, lng).
 * Uses ST_DWithin/ST_DistanceSphere or ST_Distance with geography for accuracy.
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

  // Prefer PostGIS geography for great-circle distance; fallback-safe SQL
  const sql = `
    SELECT
      j.id,
      j.title,
      j.description,
      j.status,
      j.budget_min,
      j.budget_max,
      j.address,
      j.lat,
      j.lng,
      j.category_id,
      c.name AS category_name,
      j.customer_id,
      j.created_at,
      j.scheduled_at,
      CASE
        WHEN j.lat IS NOT NULL AND j.lng IS NOT NULL
          THEN (ST_DistanceSphere(
                 ST_MakePoint(j.lng, j.lat)::geometry,
                 ST_MakePoint($2, $1)::geometry
               ) / 1000.0)
        ELSE NULL
      END AS distance_km
    FROM jobs j
    LEFT JOIN service_categories c ON c.id = j.category_id
    WHERE j.status = 'pending'
      AND j.lat IS NOT NULL
      AND j.lng IS NOT NULL
      AND ST_DWithin(
            ST_MakePoint(j.lng, j.lat)::geography,
            ST_MakePoint($2, $1)::geography,
            $3
          )
    ORDER BY distance_km ASC NULLS LAST, j.created_at DESC
  `;

  try {
    const result = await pool.query(sql, [lat, lng, radiusMeters]);
    return result.rows;
  } catch (error) {
    console.error('[spatialController] getNearbyJobs error:', error);
    throw error;
  }
}
