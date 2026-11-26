/**
 * LocalPros · controllers/authController.js
 * Signup + logout handlers. Login is handled by Passport's local strategy.
 *
 * Passwords are hashed with bcrypt using 10 salt rounds. The plain-text
 * password is never stored; Passport verifies logins with bcrypt.compare.
 */
import pool from '../config/db.js';
import { csrfCookieName } from '../middleware/security.js';
import { hashPassword, validatePassword } from '../lib/password.js';
import { isValidEmail, normalizeEmail } from '../lib/email.js';

/** Whitelist the requested role — anything other than "provider" is a customer. */
export function normalizeRole(role) {
  return role === 'provider' ? 'provider' : 'customer';
}

/** Split a full name into first/last parts. */
function splitName(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const firstName = parts.shift() || '';
  const lastName = parts.join(' ') || '';
  return { firstName, lastName };
}

/**
 * POST /signup
 * Hashes the submitted password (10 rounds), inserts the user, then logs
 * them in by creating a session (req.login).
 */
export async function signup(req, res) {
  const { name, email, password, phone, role, skill } = req.body || {};

  if (!name || name.trim().length < 2) {
    return res.status(400).json({ error: 'Please enter your full name.' });
  }
  if (!email || !isValidEmail(email)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  const passwordCheck = validatePassword(password, { email });
  if (!passwordCheck.ok) {
    return res.status(400).json({ error: passwordCheck.error });
  }

  const userRole = normalizeRole(role);
  const { firstName, lastName } = splitName(name);
  const normalizedEmail = normalizeEmail(email);

  try {
    // Hash the password with bcrypt (shared settings in lib/password.js).
    const passwordHash = await hashPassword(password);

    const result = await pool.query(
      `INSERT INTO users (first_name, last_name, email, phone, password_hash, role)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, first_name, last_name, email, phone, role, created_at`,
      [firstName, lastName, normalizedEmail, phone || null, passwordHash, userRole]
    );

    const user = result.rows[0];

    // Establish the session cookie for the new user.
    return req.login(user, (err) => {
      if (err) {
        console.error('[auth] signup session error:', err);
        return res.status(500).json({ error: 'Account created, but sign-in failed. Please log in.' });
      }
      return res.status(201).json({
        message: 'Account created.',
        user,
        skill: skill || null,
        redirect: userRole === 'provider' ? '/provider/dashboard' : '/customer/dashboard',
      });
    });
  } catch (error) {
    if (error.code === '23505') {
      // Deliberately generic: do not confirm whether the email/phone is taken
      // (avoids account enumeration).
      return res.status(400).json({
        error:
          "We couldn't create your account with those details. If you already have an account, please sign in instead.",
      });
    }
    console.error('[auth] signup error:', error);
    return res.status(500).json({ error: 'Could not create your account. Please try again.' });
  }
}

/**
 * POST /logout
 * Destroys the session and clears the session + CSRF cookies. Returns JSON for
 * fetch clients and redirects home for browser form submissions.
 */
export function logout(req, res, next) {
  // Mirror the session cookie options so the browser actually drops the
  // cookie (a mismatched secure/sameSite flag would leave it in place).
  const cookieOptions = {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  };

  req.logout((err) => {
    if (err) return next(err);
    req.session.destroy((destroyErr) => {
      if (destroyErr) return next(destroyErr);
      res.clearCookie("connect.sid", cookieOptions);
      res.clearCookie(csrfCookieName, cookieOptions);
      // Clear the browser HTTP cache on logout (Cache Storage is cleared
      // client-side by core.js via the ?signedout=1 redirect below).
      res.set("Clear-Site-Data", '"cache"');
      // Browser form submissions land on the public homepage, logged out.
      if (req.accepts("html")) return res.redirect("/?signedout=1");
      return res.json({ message: "Logged out." });
    });
  });
}

/**
 * GET /me
 * Returns the currently authenticated user (from the session).
 */
export function currentUser(req, res) {
  if (req.isAuthenticated && req.isAuthenticated()) {
    return res.json({ user: req.user });
  }
  return res.status(401).json({ error: 'Not authenticated.' });
}
