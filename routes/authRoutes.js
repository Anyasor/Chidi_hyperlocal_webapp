/**
 * LocalPros · routes/authRoutes.js
 * Authentication endpoints: signup, login (passport-local + google), logout, me.
 */
import express from 'express';
import passport from 'passport';
import { signup, logout, currentUser } from '../controllers/authController.js';
import { authLimiter } from '../middleware/security.js';

const router = express.Router();

router.post('/signup', authLimiter, signup);

// Google OAuth
router.get('/auth/google', (req, res, next) => {
  const role = String(req.query.role || '').toLowerCase() === 'provider' ? 'provider' : 'customer';
  // Remember the requested role for a brand-new account. Existing users keep
  // whatever role is already stored on their row.
  if (req.session) req.session.oauthRole = role;
  passport.authenticate('google', {
    scope: ['profile', 'email'],
    // Without this, Google silently reuses an existing Google session and the
    // user never sees the login screen. `login` forces re-authentication.
    prompt: 'login',
  })(req, res, next);
});

router.get(
  '/auth/google/callback',
  passport.authenticate('google', { failureRedirect: '/login?oauth=error' }),
  (req, res, next) => {
    if (req.session && req.session.oauthRole) delete req.session.oauthRole;
    // Same fixation protection the local login path uses: rotate the session
    // before establishing the authenticated one.
    req.session.regenerate((regenErr) => {
      if (regenErr) return next(regenErr);
      return req.login(req.user, (loginErr) => {
        if (loginErr) return next(loginErr);
        const role = req.user.role || 'customer';
        return res.redirect(role === 'provider' ? '/provider/dashboard' : '/customer/dashboard');
      });
    });
  }
);

// Passport local strategy → custom callback so we can return JSON.
router.post('/login', authLimiter, (req, res, next) => {
  passport.authenticate('local', (err, user, info) => {
    if (err) return next(err);
    if (!user) {
      return res.status(401).json({ error: (info && info.message) || 'Invalid credentials.' });
    }
    req.session.regenerate((regenErr) => {
      if (regenErr) return next(regenErr);
      return req.login(user, (loginErr) => {
        if (loginErr) return next(loginErr);
        return res.json({
          message: 'Signed in.',
          user,
          redirect: user.role === 'provider' ? '/provider/dashboard' : '/customer/dashboard',
        });
      });
    });
  })(req, res, next);
});

// Logout is POST-only (CSRF-protected) — no GET side effects.
router.post('/logout', logout);
router.get('/me', currentUser);

export default router;
