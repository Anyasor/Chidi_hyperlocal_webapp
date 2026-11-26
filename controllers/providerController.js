/**
 * LocalPros · controllers/providerController.js
 * ---------------------------------------------------------------------------
 * The provider dashboard's write endpoints — the actions that let a provider
 * drive a job and keep the customer's view live:
 *
 *   POST /provider/jobs/:id/accept     pending → accepted (atomic claim)
 *   POST /provider/jobs/:id/decline    hide a lead for this provider only
 *   POST /provider/jobs/:id/status     accepted → in_progress → completed,
 *                                      or a milestone note ("on_the_way"/"arrived")
 *   POST /provider/jobs/:id/delete     hide one of this provider's jobs
 *   POST /provider/service-area        lat/lng + radius + offered categories
 *
 * Accept/decline/status answer JSON for fetch clients (the dashboard) and fall
 * back to a redirect + flash for plain browser form posts. Every response is
 * confirmed by the server: the client rolls its optimistic UI back on a non-2xx.
 *
 * Ownership is enforced here and, for status moves, again inside the
 * transactional job service (`expectedProviderId`).
 */
import pool from "../config/db.js";
import {
  JOB_STATUS,
  JOB_MILESTONES,
  JobConflictError,
  JobNotFoundError,
  JobTransitionError,
  claimJob,
  transitionJob,
  recordJobNote,
  statusLabel,
  milestoneLabel,
} from "../services/jobService.js";
import { publishJobTaken, publishJobUpdate } from "../lib/realtime.js";
import {
  declineJob,
  hideJobForProvider,
  listActiveCategories,
  saveServiceArea,
} from "../services/providerService.js";

/** Respond with JSON for fetch/XHR/API clients, HTML for browsers. */
function wantsJson(req) {
  if (req.xhr) return true;
  const accept = req.get("accept") || "";
  if (accept.includes("application/json")) return true;
  const contentType = req.get("content-type") || "";
  if (contentType.includes("application/json")) return true;
  return typeof req.accepts === "function" && req.accepts("json") && !req.accepts("html");
}

function setFlash(req, type, message) {
  if (req.session) req.session.flash = { type, message };
}

function parseId(value) {
  const n = Number.parseInt(value, 10);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * Send the outcome as JSON or as a flash + redirect. `redirectTo` defaults to
 * the provider dashboard.
 */
function respond(req, res, status, payload, redirectTo = "/provider/dashboard") {
  if (wantsJson(req)) return res.status(status).json(payload);
  if (status >= 400) {
    setFlash(req, "error", (payload && payload.error) || "Something went wrong.");
  } else if (payload && payload.message) {
    setFlash(req, "success", payload.message);
  }
  return res.redirect(redirectTo);
}

/** Map a job-service error to an HTTP status. */
export function statusForError(error) {
  if (error instanceof JobNotFoundError) return 404;
  if (error instanceof JobConflictError || error instanceof JobTransitionError) return 409;
  return null;
}

/** The customer/provider pair for a job (used to address the socket rooms). */
async function jobParties(jobId) {
  const { rows } = await pool.query(
    "SELECT customer_id, provider_id FROM jobs WHERE id = $1",
    [jobId]
  );
  return rows[0] || {};
}

/* ------------------------------------------------------------------ accept */

/**
 * Claim a job through the transactional service, then return everything HTTP
 * callers need: the full job row (address included), its conversation id and
 * the parties to notify. The status event and conversation are written in the
 * SAME transaction as the status change — no more half-accepted jobs.
 */
export async function claimJobForProvider(providerId, jobId) {
  const claim = await claimJob({ jobId, providerId, actorUserId: providerId });

  const { rows } = await pool.query(
    `SELECT j.*, c.id AS conversation_id
       FROM jobs j
       LEFT JOIN conversations c ON c.booking_id = j.id
      WHERE j.id = $1`,
    [jobId]
  );
  const job = rows[0] || null;

  // Best-effort realtime fan-out: a socket hiccup never undoes a valid claim.
  try {
    publishJobTaken(jobId, providerId);
    publishJobUpdate([providerId, job && job.customer_id].filter(Boolean), {
      jobId,
      status: claim.to,
      statusLabel: statusLabel(claim.to),
      milestone: null,
    });
  } catch (error) {
    // ignore side effects
  }

  return {
    claim,
    job,
    conversationId: job ? job.conversation_id : null,
    customerId: job ? job.customer_id : null,
  };
}

/** POST /provider/jobs/:id/accept — pending → accepted, exactly one winner. */
export async function acceptJob(req, res, next) {
  const providerId = req.user && req.user.id;
  if (!providerId) {
    if (wantsJson(req)) return res.status(401).json({ error: "Not authenticated." });
    if (req.session) req.session.flash = { type: "error", message: "Not authenticated." };
    return res.redirect("/login");
  }
  const jobId = parseId(req.params.id);
  if (!jobId) {
    if (wantsJson(req)) return res.status(404).json({ error: "Job not found." });
    if (req.session) req.session.flash = { type: "error", message: "Job not found." };
    return res.redirect("/provider/dashboard");
  }

  try {
    const result = await claimJobForProvider(providerId, jobId);
    if (wantsJson(req)) {
      return res.status(200).json({
        ok: true,
        jobId,
        status: result.claim.to,
        message: "Accepted.",
        job: result.job,
        conversationId: result.conversationId,
      });
    }
    if (req.session) req.session.flash = { type: "success", message: "Lead accepted." };
    return res.redirect("/provider/dashboard");
  } catch (error) {
    const status = statusForError(error);
    if (status === 409) {
      if (wantsJson(req)) return res.status(409).json({ error: "This job was just taken by another provider." });
      if (req.session) req.session.flash = { type: "error", message: "This job was just taken by another provider." };
      return res.redirect("/provider/dashboard");
    }
    if (status === 404) {
      if (wantsJson(req)) return res.status(404).json({ error: "Job not found." });
      if (req.session) req.session.flash = { type: "error", message: "Job not found." };
      return res.redirect("/provider/dashboard");
    }
    return next(error);
  }
}

/* ----------------------------------------------------------------- decline */

/** POST /provider/jobs/:id/decline — hide a lead for THIS provider only. */
export async function declineLead(req, res, next) {
  const providerId = req.user && req.user.id;
  if (!providerId) return respond(req, res, 401, { error: "Not authenticated." });
  const jobId = parseId(req.params.id);
  if (!jobId) return respond(req, res, 404, { error: "Job not found." });

  try {
    await declineJob(jobId, providerId);
    return respond(
      req,
      res,
      200,
      { ok: true, jobId, message: "Lead hidden." },
      "/provider/dashboard#leads"
    );
  } catch (error) {
    return next(error);
  }
}

/* ------------------------------------------------------------------ status */

/**
 * POST /provider/jobs/:id/status
 * Body: { to: 'in_progress'|'completed' }  OR  { milestone: 'on_my_way'|'arrived' }
 */
export async function updateJobStatus(req, res, next) {
  const providerId = req.user && req.user.id;
  if (!providerId) return respond(req, res, 401, { error: "Not authenticated." });
  const jobId = parseId(req.params.id);
  if (!jobId) return respond(req, res, 404, { error: "Job not found." });

  const body = req.body || {};
  const to = typeof body.to === "string" ? body.to.trim() : "";
  const milestone = typeof body.milestone === "string" ? body.milestone.trim() : "";
  const REDIRECT = "/provider/dashboard#leads";

  try {
    const parties = await jobParties(jobId);
    if (!parties.customer_id) {
      return respond(req, res, 404, { error: "Job not found." }, REDIRECT);
    }

    if (to && Object.values(JOB_STATUS).includes(to)) {
      const result = await transitionJob({
        jobId,
        to,
        actorUserId: providerId,
        actorRole: "provider",
        expectedProviderId: providerId,
      });
      const label = statusLabel(result.to);
      publishJobUpdate([providerId, parties.customer_id], {
        jobId,
        status: result.to,
        statusLabel: label,
        milestone: null,
      });
      return respond(
        req,
        res,
        200,
        { ok: true, jobId, status: result.to, statusLabel: label, message: `Marked “${label}”.` },
        REDIRECT
      );
    }

    if (milestone && Object.values(JOB_MILESTONES).includes(milestone)) {
      if (Number(parties.provider_id) !== Number(providerId)) {
        return respond(
          req,
          res,
          409,
          { error: "This job is not assigned to you." },
          REDIRECT
        );
      }
      const result = await recordJobNote({ jobId, note: milestone, actorUserId: providerId });
      publishJobUpdate([providerId, parties.customer_id], {
        jobId,
        status: result.status,
        statusLabel: statusLabel(result.status),
        milestone,
        milestoneLabel: milestoneLabel(milestone),
      });
      return respond(
        req,
        res,
        200,
        {
          ok: true,
          jobId,
          status: result.status,
          milestone,
          milestoneLabel: milestoneLabel(milestone),
          message: `Shared “${milestoneLabel(milestone)}”.`,
        },
        REDIRECT
      );
    }

    return respond(
      req,
      res,
      400,
      { error: "Provide a valid status (`to`) or milestone." },
      REDIRECT
    );
  } catch (error) {
    const status = statusForError(error);
    if (status) {
      return respond(req, res, status, { error: error.message }, REDIRECT);
    }
    return next(error);
  }
}

/* ------------------------------------------------------------------- delete */

/**
 * POST /provider/jobs/:id/delete
 * Hide one of this provider's active jobs from their dashboard only. The
 * booking stays in the database for the customer, conversations and history.
 */
export async function deleteJobForProvider(req, res, next) {
  const providerId = req.user && req.user.id;
  if (!providerId) return respond(req, res, 401, { error: "Not authenticated." });
  const jobId = parseId(req.params.id);
  if (!jobId) return respond(req, res, 404, { error: "Job not found." });

  const REDIRECT = "/provider/dashboard#leads";
  try {
    const removed = await hideJobForProvider(jobId, providerId);
    if (!removed) {
      return respond(
        req,
        res,
        404,
        { error: "Job not found or not assigned to you." },
        REDIRECT
      );
    }
    return respond(
      req,
      res,
      200,
      { ok: true, jobId, message: "Job removed from your dashboard." },
      REDIRECT
    );
  } catch (error) {
    return next(error);
  }
}

/** Backwards-compatible name for older callers. */
export const deleteCompletedJob = deleteJobForProvider;

/* ------------------------------------------------------------- service area */

/**
 * Validate the service-area / services form. Returns `{ errors, values }`.
 * Exported so it can be unit-tested without a database.
 */
export function validateServiceArea(body = {}, { validCategoryIds = null } = {}) {
  const errors = {};

  const lat = Number(body.lat);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    errors.lat = "Set a valid latitude (−90 to 90).";
  }
  const lng = Number(body.lng);
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    errors.lng = "Set a valid longitude (−180 to 180).";
  }

  let radius = Number(body.radius);
  if (body.radius === undefined || body.radius === null || String(body.radius).trim() === "") {
    radius = 10;
  }
  if (!Number.isFinite(radius) || radius < 1 || radius > 100) {
    errors.radius = "Radius must be between 1 and 100 km.";
  }

  const raw = body.categoryIds ?? body.categories;
  const list = Array.isArray(raw) ? raw : raw == null ? [] : [raw];
  const ids = [...new Set(list.map((v) => Number.parseInt(v, 10)).filter((n) => Number.isInteger(n) && n > 0))];
  if (!ids.length) {
    errors.categoryIds = "Choose at least one service you offer.";
  } else if (Array.isArray(validCategoryIds) && !ids.every((id) => validCategoryIds.includes(id))) {
    errors.categoryIds = "One of those services is not available.";
  }

  return { errors, values: { lat, lng, radiusKm: radius, categoryIds: ids } };
}

/** POST /provider/service-area — save coordinates, radius and categories. */
export async function updateServiceArea(req, res, next) {
  const REDIRECT = "/provider/dashboard#service-area";
  const providerId = req.user && req.user.id;
  if (!providerId) return res.redirect("/login");

  try {
    const categories = await listActiveCategories();
    const { errors, values } = validateServiceArea(req.body || {}, {
      validCategoryIds: categories.map((c) => c.id),
    });

    const firstError = Object.values(errors)[0];
    if (firstError) {
      if (wantsJson(req)) return res.status(400).json({ error: firstError, errors });
      setFlash(req, "error", firstError);
      return res.redirect(REDIRECT);
    }

    await saveServiceArea(providerId, values);

    const count = values.categoryIds.length;
    const message = `Service area saved — ${count} service${count === 1 ? "" : "s"}, ${values.radiusKm} km radius.`;
    if (wantsJson(req)) return res.json({ ok: true, message, ...values });
    setFlash(req, "success", message);
    return res.redirect(REDIRECT);
  } catch (error) {
    return next(error);
  }
}
