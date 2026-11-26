/**
 * LocalPros · controllers/jobController.js
 * Real persistence for the job-posting wizard.
 *
 *   POST /jobs/new   (authenticated)
 *
 * Accepts application/json OR application/x-www-form-urlencoded bodies.
 * Validates input server-side, resolves the category to its DB id, resolves
 * the service address (typed "new" address, GPS/lat-lng pair, or the
 * customer's saved default address — falling back to a typed address / pin
 * when the account has no saved address), stores photo *references* (safe
 * file names — real uploads would go through a multipart uploader first and
 * the resulting paths would arrive here), then INSERTs a secure parameterized
 * row into `jobs` and redirects to /customer/dashboard.
 */
import pool from '../config/db.js';
import { serviceCategories as mockCategories } from '../config/mockData.js';
import { formatNaira, nairaToKobo, parseNairaToKobo } from '../lib/money.js';
import { notifyNewLead } from '../services/leadNotifier.js';

const MIN_TITLE = 5;
const MAX_TITLE = 120;
const MAX_DESCRIPTION = 3000;
const MAX_PHOTOS = 4;
const MAX_PHOTO_NAME = 120;
// Budget bounds are authored in Naira (for humans/messages) but stored in kobo.
const MIN_BUDGET_NAIRA = 500;
const MAX_BUDGET_NAIRA = 100_000_000;
const MIN_BUDGET_KOBO = nairaToKobo(MIN_BUDGET_NAIRA);
const MAX_BUDGET_KOBO = nairaToKobo(MAX_BUDGET_NAIRA);
const DEFAULT_RADIUS_KM = 10;

const SLOT_HOURS = { Morning: 8, Afternoon: 12, Evening: 16 };
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Respond with JSON for fetch/XHR/API clients, HTML for browsers. */
function wantsJson(req) {
  return Boolean(req.xhr) || (typeof req.accepts === 'function' && req.accepts('json') && !req.accepts('html'));
}

const toNum = (value, fallback = null) => {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const isValidLat = (n) => Number.isFinite(n) && n >= -90 && n <= 90;
const isValidLng = (n) => Number.isFinite(n) && n >= -180 && n <= 180;

/**
 * Normalize photo references. Clients may send an array, a JSON-encoded
 * array string, or a comma-separated list of file names. We keep only unique,
 * short, display-safe names — never raw paths or HTML.
 */
function parsePhotos(value) {
  let names = [];
  if (Array.isArray(value)) names = value;
  else if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        names = JSON.parse(trimmed);
      } catch {
        return [];
      }
    } else {
      names = trimmed.split(',');
    }
  } else {
    return [];
  }

  return [...new Set(names)]
    .map((n) => String(n).trim().replace(/[\u0000-\u001f]/g, '').slice(0, MAX_PHOTO_NAME))
    .filter(Boolean)
    .slice(0, MAX_PHOTOS);
}

/** Combine date + slot into a TIMESTAMPTZ for the jobs.scheduled_at column. */
function buildScheduledAt(when, dateStr, slot) {
  const label = String(slot || '').split(':')[0].trim();
  const hour = SLOT_HOURS[label];
  if (hour == null) return null;

  const d = when === 'today' ? new Date() : DATE_RE.test(String(dateStr || '')) ? new Date(dateStr + 'T00:00:00') : null;
  if (!d || Number.isNaN(d.getTime())) return null;
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
}

/** Active categories for re-rendering the wizard on an HTML validation error. */
async function loadActiveCategories() {
  try {
    const result = await pool.query(
      `SELECT name FROM service_categories WHERE active = true ORDER BY sort_order ASC, name ASC`
    );
    return result.rows.length ? result.rows.map((r) => r.name) : mockCategories;
  } catch {
    return mockCategories;
  }
}

/** Saved addresses for re-rendering the wizard (mirrors routes/viewRoutes.js). */
async function loadCustomerAddresses(userId) {
  try {
    const result = await pool.query(
      `SELECT id, label, address_line1, address_line2, city, state, country, lat, lng, is_default
       FROM addresses
       WHERE customer_id = $1
       ORDER BY is_default DESC, label ASC, created_at DESC`,
      [userId]
    );
    return result.rows;
  } catch {
    return [];
  }
}

export async function createJob(req, res) {
  const userId = req.user && req.user.id;
  if (!userId) {
    return res.status(401).json({ error: 'Not authenticated.' });
  }

  const body = req.body || {};
  const errors = {};
  let categoryId = null;
  let addressCode = null;

  // ---------------------------------------------------------------- category
  const categoryName = String(body.category || '').trim();
  if (!categoryName) {
    errors.category = 'Pick a service category.';
  } else {
    try {
      const catResult = await pool.query(
        `SELECT id FROM service_categories WHERE lower(name) = lower($1) OR lower(slug) = lower($1) LIMIT 1`,
        [categoryName]
      );
      if (!catResult.rows.length) {
        errors.category = `Unknown category "${categoryName}".`;
      } else {
        categoryId = catResult.rows[0].id;
      }
    } catch (error) {
      console.error('[jobs/new] category lookup error:', error.message);
      return wantsJson(req)
        ? res.status(500).json({ error: 'Could not verify the category right now.' })
        : res.status(500).render('error', { message: 'Could not verify the category right now.' });
    }
  }

  // ------------------------------------------------------------------ title
  const title = String(body.title || '').trim().slice(0, MAX_TITLE);
  if (title.length < MIN_TITLE) {
    errors.title = `Title must be at least ${MIN_TITLE} characters.`;
  }

  const description = String(body.description || '').trim().slice(0, MAX_DESCRIPTION);
  const notes = String(body.notes || '').trim().slice(0, 2000);

  // ---------------------------------------------------------------- address
  // A client that sends a typed address without an explicit mode intends to
  // use that address — never silently fall back to the saved one.
  const hasTypedAddress = String(body.address || '').trim().length >= 8;
  const addressMode = String(
    body['address-mode'] || body.addressMode || (hasTypedAddress ? 'new' : 'saved')
  );
  let address = '';
  let lat = null;
  let lng = null;

  if (addressMode === 'new') {
    address = String(body.address || '').trim();
    if (address.length < 8) {
      errors.address = 'Enter a full address, or use your current location / map pin.';
    }
    lat = toNum(body.lat);
    lng = toNum(body.lng);
    if ((lat == null) !== (lng == null)) {
      errors.address = 'Both latitude and longitude are required together.';
    } else if (lat != null && (!isValidLat(lat) || !isValidLng(lng))) {
      errors.address = 'The selected coordinates are invalid.';
    }
  } else {
    // Saved default address for this customer (best effort; optional coords).
    try {
      const addrResult = await pool.query(
        `SELECT address_line1, city, state, country, lat, lng
         FROM addresses
         WHERE customer_id = $1 AND is_default = true
         ORDER BY id DESC
         LIMIT 1`,
        [userId]
      );
      if (addrResult.rows.length) {
        const a = addrResult.rows[0];
        address = [a.address_line1, a.city, a.state].filter(Boolean).join(', ').trim();
        lat = a.lat != null ? Number(a.lat) : null;
        lng = a.lng != null ? Number(a.lng) : null;
      } else {
        // Backstop: the wizard only offers "saved" when a row exists, but a
        // customer may have no saved address (fresh signup, address removed in
        // another tab, …). Accept a typed address or GPS pin if the client sent
        // one; otherwise return a machine-readable code so the wizard can
        // switch to "Enter new address" instead of dead-ending.
        const typedAddress = String(body.address || '').trim();
        const typedLat = toNum(body.lat);
        const typedLng = toNum(body.lng);
        const coordsOk =
          typedLat != null && typedLng != null && isValidLat(typedLat) && isValidLng(typedLng);

        if (typedAddress.length >= 8) {
          address = typedAddress;
          if (coordsOk) {
            lat = typedLat;
            lng = typedLng;
          }
        } else if (coordsOk) {
          address = `Pinned location ${typedLat}, ${typedLng}`;
          lat = typedLat;
          lng = typedLng;
        } else {
          errors.address = 'No saved address found — please enter a service address.';
          addressCode = 'NO_SAVED_ADDRESS';
        }
      }
    } catch (error) {
      console.error('[jobs/new] address lookup error:', error.message);
      return wantsJson(req)
        ? res.status(500).json({ error: 'Could not load your saved address right now.' })
        : res.status(500).render('error', { message: 'Could not load your saved address right now.' });
    }
  }

  // --------------------------------------------------------------- schedule
  const when = String(body.when || 'asap');
  const dateStr = String(body.date || '');
  const slot = String(body.slot || '').trim();
  let scheduledAt = null;

  if (when === 'today' || when === 'later') {
    if (!slot) errors.slot = 'Pick a time slot.';
    if (when === 'later' && !DATE_RE.test(dateStr)) errors.date = 'Pick a preferred date.';
    scheduledAt = buildScheduledAt(when, dateStr, slot);
  }

  // --------------------------------------------------------- pricing / budget
  const pricing = String(body.pricing || 'quotes');
  let budgetMinKobo = null;
  let budgetMaxKobo = null;
  if (pricing === 'fixed') {
    // The form collects Naira; persist integer kobo only.
    const budgetKobo = parseNairaToKobo(body.budget);
    if (budgetKobo == null || budgetKobo < MIN_BUDGET_KOBO || budgetKobo > MAX_BUDGET_KOBO) {
      errors.budget = `Enter a budget between ${formatNaira(MIN_BUDGET_KOBO)} and ${formatNaira(MAX_BUDGET_KOBO)}.`;
    } else {
      budgetMinKobo = budgetKobo;
      budgetMaxKobo = budgetKobo;
    }
  }

  const radiusKm = clamp(toNum(body.radius, DEFAULT_RADIUS_KM), 1, 100);
  const photos = parsePhotos(body.photos ?? body.photoNames);

  // ------------------------------------------ preferred provider ("Book Again")
  // Optional and non-authoritative: the job still enters the normal claim/assign
  // flow, we just remember who the customer asked for.
  let preferredProviderId = null;
  const rawPreferred = body.preferred_provider_id;
  if (rawPreferred !== undefined && rawPreferred !== null && String(rawPreferred).trim() !== '') {
    const pid = Number.parseInt(rawPreferred, 10);
    if (Number.isInteger(pid)) {
      const providerCheck = await pool.query(
        `SELECT id FROM users WHERE id = $1 AND role = 'provider'`,
        [pid]
      );
      if (providerCheck.rows[0]) preferredProviderId = pid;
      else errors.preferred_provider_id = 'That specialist could not be found.';
    } else {
      errors.preferred_provider_id = 'That specialist could not be found.';
    }
  }

  if (Object.keys(errors).length > 0) {
    if (wantsJson(req)) {
      return res.status(400).json({
        error: 'Please fix the highlighted fields.',
        ...(addressCode ? { code: addressCode } : {}),
        errors,
        values: body,
      });
    }
    const categories = await loadActiveCategories();
    const addresses = await loadCustomerAddresses(userId);
    return res.status(400).render('new-job', {
      title: 'Post a Job — LocalPros',
      metaDescription: 'Post a job on LocalPros in 3 quick steps — service details, location and schedule, then budget.',
      styles: ['dashboard.css', 'job.css'],
      scripts: ['/js/core.js', '/js/job.js'],
      user: res.locals.currentUser || null,
      categories,
      addresses,
      defaultAddress: addresses.find((a) => a.is_default) || addresses[0] || null,
      selectedCategory: categoryName || body.category || '',
      formError: 'Please fix the highlighted fields before posting.',
    });
  }

  // ------------------------------------------------------------------ insert
  try {
    const baseParams = [
      userId,
      categoryId,
      title,
      description || null,
      notes || null,
      address || null,
      lat,
      lng,
      radiusKm,
      scheduledAt,
      budgetMinKobo,
      budgetMaxKobo,
      JSON.stringify(photos),
    ];

    let result;
    try {
      result = await pool.query(
        `INSERT INTO jobs (
           customer_id, category_id, title, description, notes, status,
           address, lat, lng, service_radius_km,
           scheduled_at, budget_min_kobo, budget_max_kobo, photos, preferred_provider_id
         )
         VALUES ($1, $2, $3, $4, $5, 'pending', $6, $7, $8, $9, $10, $11, $12, $13, $14)
         RETURNING id, created_at`,
        [...baseParams, preferredProviderId]
      );
    } catch (insertError) {
      // 42703 = undefined_column → the preferred-provider migration has not run
      // yet. Retry without the hint so posting a job keeps working.
      if (insertError && insertError.code === '42703') {
        result = await pool.query(
          `INSERT INTO jobs (
             customer_id, category_id, title, description, notes, status,
             address, lat, lng, service_radius_km,
             scheduled_at, budget_min_kobo, budget_max_kobo, photos
           )
           VALUES ($1, $2, $3, $4, $5, 'pending', $6, $7, $8, $9, $10, $11, $12, $13)
           RETURNING id, created_at`,
          baseParams
        );
      } else {
        throw insertError;
      }
    }

    const jobId = result.rows[0].id;
    console.log(`[jobs] created job #${jobId} (${title}) for user ${userId}`);

    // Real-time fan-out to eligible providers. Best-effort: never blocks or
    // fails the customer's POST.
    notifyNewLead(jobId).catch((error) =>
      console.error("[jobs] lead notify failed:", error.message)
    );

    if (wantsJson(req)) {
      return res.status(201).json({ message: 'Job posted.', jobId });
    }
    return res.redirect('/customer/dashboard');
  } catch (error) {
    console.error('[jobs/new] insert error:', error);
    if (wantsJson(req)) {
      return res.status(500).json({ error: 'Could not save your job right now. Please try again.' });
    }
    return res.status(500).render('error', { message: 'Could not save your job right now. Please try again.' });
  }
}