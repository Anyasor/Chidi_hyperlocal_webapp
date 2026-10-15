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
 *     ST_DWithin (geography, meters) on the generated `users.location` column
 *     and ordered by the index-backed KNN operator `<->`.
 *   • Without coordinates it still returns the top providers for the
 *     category (ordered by verified → rating → id).
 *   • Unknown categories are reported via `matched: false` so the UI can
 *     suggest nearby categories instead of showing a hollow result.
 *   • Paginated with page/limit (limit capped at MAX_PAGE_SIZE) and a stable
 *     ORDER BY (ties broken by users.id), returning `total` and `hasMore`.
 */
import pool from '../config/db.js';

const DEFAULT_RADIUS_KM = 3;
const MAX_RADIUS_KM = 50;
const DEFAULT_PAGE_SIZE = 10;
const MAX_PAGE_SIZE = 20;

const toNum = (value, fallback = null) => {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const isValidLat = (n) => Number.isFinite(n) && n >= -90 && n <= 90;
const isValidLng = (n) => Number.isFinite(n) && n >= -180 && n <= 180;

/**
 * Normalize/validate the query string. Pure and side-effect free so it can be
 * unit tested without a database. `limit` is capped at MAX_PAGE_SIZE and
 * `page` is 1-based; `offset` is derived.
 */
export function parseSearchParams(query = {}) {
  const categoryInput = String(query.category || '').trim();
  const radiusKm = clamp(toNum(query.radius, DEFAULT_RADIUS_KM), 1, MAX_RADIUS_KM);
  const lat = toNum(query.lat);
  const lng = toNum(query.lng);
  const hasCoords = isValidLat(lat) && isValidLng(lng);

  const page = Math.max(1, Math.trunc(toNum(query.page, 1)));
  const limit = clamp(
    Math.trunc(toNum(query.limit, DEFAULT_PAGE_SIZE)),
    1,
    MAX_PAGE_SIZE
  );
  const offset = (page - 1) * limit;

  return { categoryInput, radiusKm, lat, lng, hasCoords, page, limit, offset };
}

export async function search(req, res) {
  const { categoryInput, radiusKm, lat, lng, hasCoords, page, limit, offset } =
    parseSearchParams(req.query);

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
      // EXISTS instead of a join so a provider never appears twice (this is
      // what made the old DISTINCT ON necessary) and pagination stays exact.
      where.push(
        `EXISTS (
           SELECT 1 FROM provider_services ps
           WHERE ps.provider_id = u.id AND ps.category_id = $${params.length}
         )`
      );
    }

    let distanceSelect = 'NULL::double precision AS distance_km';
    let orderBy;

    if (hasCoords) {
      params.push(lng);
      const lngIdx = params.length;
      params.push(lat);
      const latIdx = params.length;
      params.push(radiusKm * 1000);
      const radiusIdx = params.length;

      const point = `ST_SetSRID(ST_MakePoint($${lngIdx}, $${latIdx}), 4326)::geography`;
      where.push(
        'u.location IS NOT NULL',
        `ST_DWithin(u.location, ${point}, $${radiusIdx})`
      );
      distanceSelect = `(u.location <-> ${point}) / 1000.0 AS distance_km`;
      // KNN ordering on the GiST-indexed geography column, ties broken by id.
      orderBy = `u.location <-> ${point} ASC, u.id ASC`;
    } else {
      orderBy = `CASE WHEN u.verified THEN 0 ELSE 1 END, u.rating DESC NULLS LAST, u.id ASC`;
    }

    const whereSql = where.join(' AND ');

    // 3) Total count (same filters, no limit/offset).
    const countResult = await pool.query(
      `SELECT COUNT(*)::int AS total FROM users u WHERE ${whereSql}`,
      params
    );
    const total = countResult.rows[0] ? countResult.rows[0].total : 0;

    // 4) The page of results.
    const rowParams = params.concat([limit, offset]);
    const limitIdx = rowParams.length - 1;
    const offsetIdx = rowParams.length;

    const rowsResult = await pool.query(
      `SELECT
         u.id,
         TRIM(u.first_name || ' ' || u.last_name) AS name,
         u.rating,
         u.verified,
         u.service_radius_km,
         ${distanceSelect}
       FROM users u
       WHERE ${whereSql}
       ORDER BY ${orderBy}
       LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
      rowParams
    );

    const providers = rowsResult.rows;

    return res.json({
      query: {
        category: categoryName,
        lat: hasCoords ? lat : null,
        lng: hasCoords ? lng : null,
        radiusKm: hasCoords ? radiusKm : null,
        page,
        limit,
      },
      matched: categoryInput ? categoryId != null : true,
      total,
      page,
      limit,
      hasMore: offset + providers.length < total,
      providers,
    });
  } catch (error) {
    console.error('[search] error:', error.message);
    // Clients show an "unavailable" message for a 503. Only DEMO_MODE builds
    // fall back to the local simulation — never a hard error page for the
    // public hero search.
    return res.status(503).json({ error: 'Search service unavailable right now.', total: 0, providers: [] });
  }
}