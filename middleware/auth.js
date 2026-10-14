/**
 * LocalPros · middleware/auth.js
 * Authentication & role-based access control (RBAC) middleware.
 *
 * Passport (configured in config/passport.js) sets `req.user` and
 * `req.isAuthenticated()` from the session cookie.
 */

/** True for API/JSON/XHR consumers (who should get JSON 401/403, not redirects). */
function isApiRequest(req) {
  return (
    req.path.startsWith('/api') ||
    Boolean(req.xhr) ||
    (typeof req.accepts === 'function' && req.accepts('json') && !req.accepts('html'))
  );
}

/**
 * requireAuth middleware
 * Redirects unauthenticated users to /login for views, or returns 401 for API routes.
 */
export function requireAuth(req, res, next) {
  if (req.isAuthenticated && req.isAuthenticated()) {
    return next();
  }

  if (isApiRequest(req)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  return res.redirect('/login');
}

/**
 * requireRole(role) factory
 * 1. requireAuth        → unauthenticated gets 401 (API) or a /login redirect (view).
 * 2. Role check         → authenticated users without the required role get
 *                         403 (API/JSON) or a redirect to their own dashboard (view).
 * @param {'customer'|'provider'|'admin'} role
 */
export function requireRole(role) {
  return (req, res, next) => {
    requireAuth(req, res, (err) => {
      if (err) return next(err);

      if (!req.user || req.user.role !== role) {
        if (isApiRequest(req)) {
          return res.status(403).json({ error: 'Forbidden', requiredRole: role });
        }
        // Friendlier for humans: send them to the area they're allowed to use.
        const home = req.user && req.user.role === 'provider' ? '/provider/dashboard' : '/customer/dashboard';
        return res.redirect(home);
      }

      return next();
    });
  };
}

/** requireAdmin — shorthand for requireRole('admin'). */
export const requireAdmin = requireRole('admin');

/**
 * attachUser middleware
 * `req.user` is already populated by passport.session(); this is a no-op
 * kept for route-level clarity / backwards compatibility.
 */
export function attachUser(_req, _res, next) {
  next();
}