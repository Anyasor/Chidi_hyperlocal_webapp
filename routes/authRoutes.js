/**
 * LocalPros · routes/authRoutes.js
 * Authentication endpoints: signup, login (passport-local), logout, me.
 */
import express from 'express';
import passport from 'passport';
import { signup, logout, currentUser } from '../controllers/authController.js';
import { authLimiter } from '../middleware/security.js';

const router = express.Router();

router.post('/signup', authLimiter, signup);

// Passport local strategy → custom callback so we can return JSON.
router.post('/login', authLimiter, (req, res, next) => {
  passport.authenticate('local', (err, user, info) => {
    if (err) return next(err);
    if (!user) {
      return res.status(401).json({ error: (info && info.message) || 'Invalid credentials.' });
    }
    // Regenerate the session id before establishing the login to prevent
    // session fixation (a pre-login session id can never become authenticated).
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
