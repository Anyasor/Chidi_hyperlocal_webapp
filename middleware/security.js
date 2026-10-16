/**
 * LocalPros · middleware/security.js
 * CSRF protection (double-submit cookie) + HTTP rate limiting.
 *
 * The CSRF token is delivered to the client in a cookie and echoed back in the
 * `x-csrf-token` header (fetch/JSON) or the `_csrf` form field (plain POST).
 * The token's HMAC is mixed with the express-session id, so rotating the
 * session (e.g. on login) invalidates any prior token.
 */
import { doubleCsrf } from "csrf-csrf";
import rateLimit from "express-rate-limit";

const isProd = process.env.NODE_ENV === "production";

/** Name of the CSRF cookie (also cleared on logout). */
export const csrfCookieName = isProd ? "__Host-lp.x-csrf-token" : "lp.x-csrf-token";

export const { doubleCsrfProtection, invalidCsrfTokenError } = doubleCsrf({
  getSecret: () => process.env.SESSION_SECRET || "",
  getSessionIdentifier: (req) => (req.session && req.session.id) || "",
  cookieName: csrfCookieName,
  cookieOptions: {
    sameSite: "lax",
    path: "/",
    secure: isProd,
    httpOnly: true,
  },
  getCsrfTokenFromRequest: (req) =>
    (req.headers && req.headers["x-csrf-token"]) ||
    (req.body && req.body._csrf) ||
    null,
});

function tooMany(_req, res) {
  res.status(429).json({ error: "Too many requests. Please try again later." });
}

/** Auth endpoints (login/signup) — slows credential stuffing. */
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.AUTH_RATE_LIMIT_MAX) || 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: tooMany,
});

/** Search API — generous, but stops bulk scraping. */
export const searchLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: Number(process.env.SEARCH_RATE_LIMIT_MAX) || 30,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: tooMany,
});

/** CSRF token endpoint — cheap, but caps token harvesting and the anonymous
    session rows each token issuance persists. */
export const csrfLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: Number(process.env.CSRF_RATE_LIMIT_MAX) || 30,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: tooMany,
});

/** POST /forgot-password — per IP (default 5 / 15 min). */
export const forgotPasswordIpLimiter = rateLimit({
  windowMs: Number(process.env.FORGOT_PASSWORD_RATE_WINDOW_MS) || 15 * 60 * 1000,
  limit: Number(process.env.FORGOT_PASSWORD_RATE_LIMIT_MAX) || 5,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: tooMany,
});

/** POST /reset-password — per IP (default 10 / 15 min). */
export const resetPasswordIpLimiter = rateLimit({
  windowMs: Number(process.env.RESET_PASSWORD_RATE_WINDOW_MS) || 15 * 60 * 1000,
  limit: Number(process.env.RESET_PASSWORD_RATE_LIMIT_MAX) || 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: tooMany,
});

/**
 * A tiny in-memory fixed-window limiter keyed by an arbitrary string.
 *
 * Trade-off (documented in the README): this is per-process and resets on
 * restart, so it is not shared across a multi-instance deployment. It is used
 * for the per-EMAIL forgot-password cap, where express-rate-limit's IP-oriented
 * defaults do not apply. For horizontal scale, back it with the database.
 *
 * @param {{windowMs: number, max: number, keyFn: (req) => string}} options
 */
export function createKeyedRateLimiter({ windowMs, max, keyFn }) {
  const hits = new Map();
  let lastSweep = Date.now();

  return function keyedRateLimiter(req, res, next) {
    const key = keyFn(req);
    if (!key) return next(); // nothing to key on; the IP limiter still applies

    const now = Date.now();
    if (now - lastSweep > windowMs) {
      for (const [k, entry] of hits) if (entry.resetAt <= now) hits.delete(k);
      lastSweep = now;
    }

    let entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;

    if (entry.count > max) return tooMany(req, res);
    return next();
  };
}

/** POST /forgot-password — per normalized email (default 5 / 15 min). */
export const forgotPasswordEmailLimiter = createKeyedRateLimiter({
  windowMs: Number(process.env.FORGOT_PASSWORD_EMAIL_RATE_WINDOW_MS) || 15 * 60 * 1000,
  max: Number(process.env.FORGOT_PASSWORD_EMAIL_RATE_LIMIT_MAX) || 5,
  keyFn: (req) => String((req.body && req.body.email) || "").trim().toLowerCase(),
});
