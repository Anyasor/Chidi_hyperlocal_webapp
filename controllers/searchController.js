/**
 * LocalPros · controllers/searchController.js
 * Real geospatial hero search.
 *
 *   GET /api/search?category=&lat=&lng=&radius=
 *
 * Semantics:
 *   • Searches verified service providers (users.role = 'provider') that are
 *     mapped to a category in `provider_services`.
 *   • When lat/lng are supplied, results are filtered with PostGIS
 *     ST_DWithin (geography, meters) and ordered by great-circle distance
 *     computed with ST_DistanceSphere.
 *   • Without coordinates it still returns the top providers for the
 *     category (ordered by verified → rating), so "typed location only"
 *     searches keep working.
 *   • Unknown categories are reported via `matched: false` so the UI can
 *     suggest nearby categories instead of showing a hollow result.
 */
import pool from '../config/db.js';

const DEFAULT_RADIUS_KM = 3;
const MAX_RADIUS_KM = 50;
const MAX_RESULTS = 50;

const toNum = (value, fallback = null) => {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const isValidLat = (n) => Number.isFinite(n) && n >= -90 && n <= 90;
const isValidLng = (n) => Number.isFinite(n) && n >= -180 && n <= 180;

export async function search(req, res) {
  const categoryInput = String(req.query.category || '').trim();
  const radiusKm = clamp(toNum(req.query.radius, DEFAULT_RADIUS_KM), 1, MAX_RADIUS_KM);
  const lat = toNum(req.query.lat);
  const lng = toNum(req.query.lng);
  const hasCoords = isValidLat(lat) && isValidLng(lng);

  try {
    // 1) Normalize the requested category to a real service_categories row.
    let categoryId = null;
    let categoryName = null;
    if (categoryInput) {
      const catResult = await pool.query(
        `SELECT id, name
         FROM service_categories
         WHERE lower(name) = lower($1) OR lower(slug) = lower($1)
         LIMIT 1`,
        [categoryInput]
      );
      if (catResult.rows.length) {
        categoryId = catResult.rows[0].id;
        categoryName = catResult.rows[0].name;
      }
    }

    // 2) Build a fully parameterized provider query.
    const params = [];
    const where = ["u.role = 'provider'"];

    if (categoryId != null) {
      params.push(categoryId);
      where.push(`ps.category_id = $${params.length}`);
    }

    let distanceSelect = 'NULL AS distance_km';
    if (hasCoords) {
      params.push(lng, lat, radiusKm * 1000); // $N-2 = lng, $N-1 = lat, $N = radius(m)
      where.push(
        'u.lat IS NOT NULL AND u.lng IS NOT NULL',
        `ST_DWithin(
           ST_MakePoint(u.lng, u.lat)::geography,
           ST_MakePoint($${params.length - 2}, $${params.length - 1})::geography,
           $${params.length}
         )`
      );
      distanceSelect =
        `(ST_DistanceSphere(
           ST_MakePoint(u.lng, u.lat)::geometry,
           ST_MakePoint($${params.length - 2}, $${params.length - 1})::geometry
         ) / 1000.0) AS distance_km`;
    }

    const sql = `
      SELECT id, name, rating, verified, service_radius_km, distance_km
      FROM (
        SELECT DISTINCT ON (u.id)
          u.id,
          TRIM(u.first_name || ' ' || u.last_name) AS name,
          u.rating,
          u.verified,
          u.service_radius_km,
          ${distanceSelect}
        FROM users u
        JOIN provider_services ps ON ps.provider_id = u.id
        ${where.length ? 'WHERE ' + where.join('\n  AND ') : ''}
        ORDER BY u.id,
          ${hasCoords ? 'distance_km ASC NULLS LAST,' : ''}
          CASE WHEN u.verified THEN 0 ELSE 1 END,
          u.rating DESC NULLS LAST
      ) t
      ORDER BY
        ${hasCoords ? 't.distance_km ASC NULLS LAST,' : ''}
        CASE WHEN t.verified THEN 0 ELSE 1 END,
        t.rating DESC NULLS LAST,
        t.id ASC
      LIMIT ${MAX_RESULTS}
    `;

    const result = await pool.query(sql, params);

    return res.json({
      query: {
        category: categoryName,
        lat: hasCoords ? lat : null,
        lng: hasCoords ? lng : null,
        radiusKm: hasCoords ? radiusKm : null,
      },
      matched: categoryInput ? categoryId != null : true,
      total: result.rows.length,
      providers: result.rows,
    });
  } catch (error) {
    console.error('[search] error:', error.message);
    // Clients show an "unavailable" message for a 503. Only DEMO_MODE builds
    // fall back to the local simulation — never a hard error page for the
    // public hero search.
    return res.status(503).json({ error: 'Search service unavailable right now.', total: 0, providers: [] });
  }
}