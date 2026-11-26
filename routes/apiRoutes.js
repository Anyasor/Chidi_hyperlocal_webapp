/**
 * LocalPros · routes/apiRoutes.js
 * JSON API routes (all under /api).
 */
import express from 'express';
import { search } from '../controllers/searchController.js';
import { searchLimiter } from '../middleware/security.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import pool from '../config/db.js';
import {
  getNavCounts,
  getUnreadNotificationCount,
} from '../services/dashboardService.js';
import { claimJobForProvider, statusForError } from '../controllers/providerController.js';
import {
  getJobMessages,
  postJobMessage,
} from '../controllers/jobMessageController.js';
import { buildIceServers } from '../lib/webrtcConfig.js';

const router = express.Router();

/**
 * requireAuth detects API requests via req.path, but Express strips the /api
 * mount prefix inside this router. Mark these JSON-only chat requests as XHR
 * so unauthenticated callers get 401 instead of a login redirect. Scoped to
 * this router only — global auth/Passport logic is untouched.
 */
function requireJsonAuth(req, res, next) {
  // `req.xhr` is getter-only on modern Node; the Accept header is the other
  // signal requireAuth uses to recognize JSON/XHR callers.
  req.headers.accept = "application/json";
  return requireAuth(req, res, next);
}

// GET /api/search?category=&lat=&lng=&radius= — PostGIS provider search.
router.get('/search', searchLimiter, search);

/**
 * POST /api/bookings (Customer Book Service)
 */
router.post('/bookings', requireAuth, async (req, res) => {
  const userId = req.user && req.user.id;
  if (!userId) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  try {
    const body = req.body || {};
    const {
      service_id,
      category_id,
      title,
      description,
      notes,
      lat,
      lng,
      address,
      customer_id,
    } = body;

    const custId = customer_id || userId;
    const svcId = service_id || category_id;

    let locationPoint = null;
    if (lat != null && lng != null) {
      const latNum = Number(lat);
      const lngNum = Number(lng);
      if (Number.isFinite(latNum) && Number.isFinite(lngNum)) {
        locationPoint = `SRID=4326;POINT(${lngNum} ${latNum})`;
      }
    }

    const result = await pool.query(
      `INSERT INTO jobs (
         customer_id, provider_id, service_id, category_id, title, description, notes, status, address, lat, lng, location, location_geom
       )
       VALUES (
         $1, NULL, $2, $3, $4, $5, $6, 'pending', $7, $8, $9,
         CASE WHEN $10::text IS NOT NULL THEN ST_GeomFromEWKT($10) ELSE NULL END,
         CASE WHEN $10::text IS NOT NULL THEN ST_GeomFromEWKT($10) ELSE NULL END
       )
       RETURNING *`,
      [
        custId,
        svcId || null,
        svcId || null,
        title || 'Service Request',
        description || null,
        notes || null,
        address || null,
        lat != null ? Number(lat) : null,
        lng != null ? Number(lng) : null,
        locationPoint,
      ]
    );

    return res.status(201).json({ ok: true, booking: result.rows[0] });
  } catch (error) {
    console.error('[POST /api/bookings] error:', error.message);
    return res.status(500).json({ error: 'Could not create booking.' });
  }
});

/**
 * GET /api/nav-counts
 */
router.get('/nav-counts', requireAuth, async (req, res) => {
  const userId = req.user.id;
  try {
    const counts = await getNavCounts(userId);
    const unreadNotifications = await getUnreadNotificationCount(userId);
    return res.json({
      activeBookings: counts.activeBookings,
      activeJobs: counts.activeJobs,
      unreadMessages: counts.unreadMessages,
      unreadNotifications,
    });
  } catch (error) {
    return res.json({
      activeBookings: 0,
      activeJobs: 0,
      unreadMessages: 0,
      unreadNotifications: 0,
    });
  }
});

async function acceptJobHandler(req, res) {
  const providerId = req.user && req.user.id;
  const jobId = parseInt(req.params.id, 10);

  if (!providerId) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (!Number.isInteger(jobId) || jobId < 1) {
    return res.status(400).json({ error: 'Invalid job id' });
  }

  try {
    const result = await claimJobForProvider(providerId, jobId);
    return res.status(200).json({
      ok: true,
      job: result.job,
      conversationId: result.conversationId,
      status: result.claim.to,
    });
  } catch (error) {
    const status = statusForError(error);
    if (status === 404) return res.status(404).json({ error: 'Job not found' });
    if (status === 409) {
      return res.status(409).json({ error: 'This job was just taken by another provider.' });
    }
    console.error('[PUT /api/jobs/:id/accept] error:', error.message);
    return res.status(500).json({ error: 'Could not accept job.' });
  }
}

/**
 * PUT /api/jobs/:id/accept (Provider Accept Lead)
 */
router.put('/jobs/:id/accept', requireRole('provider'), acceptJobHandler);
router.post('/jobs/:id/accept', requireRole('provider'), acceptJobHandler);

/**
 * GET /api/customer/active-booking
 */
router.get('/customer/active-booking', requireAuth, async (req, res) => {
  const userId = req.user && req.user.id;
  if (!userId) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  try {
    const result = await pool.query(
      `SELECT * FROM jobs 
       WHERE customer_id = $1 
         AND status IN ('pending', 'accepted', 'in_progress')
       ORDER BY 
         CASE status 
           WHEN 'in_progress' THEN 1 
           WHEN 'accepted' THEN 2 
           WHEN 'pending' THEN 3 
         END,
         created_at DESC
       LIMIT 1`,
      [userId]
    );

    if (result.rowCount === 0) {
      return res.status(200).json({ activeBooking: null });
    }

    return res.status(200).json({ activeBooking: result.rows[0] });
  } catch (error) {
    console.error('[GET /api/customer/active-booking] error:', error.message);
    return res.status(500).json({ error: 'Could not fetch active booking.' });
  }
});

/**
 * GET /api/provider/leads
 * Dynamic PostGIS geospatial queries for provider dashboard
 */
router.get('/provider/leads', requireRole('provider'), async (req, res) => {
  const providerId = req.user && req.user.id;
  if (!providerId) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  try {
    // Try to match the exact pattern from requirements
    const result = await pool.query(
      `SELECT 
        j.id AS job_id,
        j.title,
        j.description,
        j.created_at,
        COALESCE(s.name, sc.name) AS service_name,
        ROUND((ST_Distance(
          COALESCE(j.location, ST_SetSRID(ST_MakePoint(j.lng, j.lat), 4326)::geography),
          COALESCE(p.location, pr.location, ST_SetSRID(ST_MakePoint(p.lng, p.lat), 4326)::geography)
        ) / 1000)::numeric, 1) AS distance_km
      FROM jobs j
      LEFT JOIN services s ON j.service_id = s.id
      LEFT JOIN service_categories sc ON (j.service_id = sc.id OR j.category_id = sc.id)
      LEFT JOIN provider_services ps ON (ps.provider_id = $1 AND (ps.service_id = COALESCE(j.service_id, j.category_id) OR ps.category_id = COALESCE(j.service_id, j.category_id)))
      LEFT JOIN providers pr ON pr.id = $1
      LEFT JOIN users p ON p.id = $1
      WHERE j.status = 'pending'
        AND j.provider_id IS NULL
        AND (ps.provider_id = $1 OR j.preferred_provider_id = $1)
        AND COALESCE(p.is_online, pr.is_online, true) = true
        AND COALESCE(j.location, p.location, pr.location) IS NOT NULL
        AND (
          j.preferred_provider_id = $1
          OR ST_DWithin(
            COALESCE(j.location, ST_SetSRID(ST_MakePoint(j.lng, j.lat), 4326)::geography),
            COALESCE(p.location, pr.location, ST_SetSRID(ST_MakePoint(p.lng, p.lat), 4326)::geography),
            COALESCE(pr.service_radius_meters, p.service_radius_meters, (COALESCE(p.service_radius_km, pr.service_radius_km, 10) * 1000))::double precision
          )
        )
      ORDER BY j.created_at DESC`,
      [providerId]
    );

    return res.status(200).json({ leads: result.rows });
  } catch (error) {
    console.error('[GET /api/provider/leads] error:', error.message);
    return res.status(500).json({ error: 'Could not fetch leads.' });
  }
});

/**
 * Job-scoped dashboard chat.
 * GET is deliberately NOT rate-limited: the widget polls every 4 seconds.
 * POST still goes through the global CSRF middleware (x-csrf-token header).
 */
router.get('/messages/:jobId', requireJsonAuth, getJobMessages);
router.post('/messages/:jobId', requireJsonAuth, postJobMessage);

/**
 * ICE servers for PeerJS. Auth-only so anonymous callers cannot enumerate the
 * deployment's TURN configuration. Credentials are never rendered into EJS.
 */
router.get('/webrtc-config', requireJsonAuth, (req, res) => {
  if (!req.isAuthenticated || !req.isAuthenticated()) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  return res.status(200).json({ iceServers: buildIceServers() });
});

export default router;
