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
