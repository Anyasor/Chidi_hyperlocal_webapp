/**
 * LocalPros · controllers/authController.js
 * Signup + logout handlers. Login is handled by Passport's local strategy.
 *
 * Passwords are hashed with bcrypt using 10 salt rounds. The plain-text
 * password is never stored; Passport verifies logins with bcrypt.compare.
 */
import bcrypt from 'bcrypt';
import pool from '../config/db.js';

const SALT_ROUNDS = 10;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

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
  if (!email || !EMAIL_RE.test(String(email).trim())) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  if (!password || String(password).length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  }

  const userRole = role === 'provider' ? 'provider' : 'customer';
  const { firstName, lastName } = splitName(name);
  const normalizedEmail = String(email).trim().toLowerCase();

  try {
    // Hash the password with bcrypt — 10 rounds.
    const passwordHash = await bcrypt.hash(String(password), SALT_ROUNDS);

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
      return res.status(409).json({ error: 'An account with that email already exists.' });
    }
    console.error('[auth] signup error:', error);
    return res.status(500).json({ error: 'Could not create your account. Please try again.' });
  }
}

/**
 * POST /logout
 * Destroys the session and clears the session cookie.
 */
export function logout(req, res) {
  req.logout((err) => {
    if (err) {
      console.error('[auth] logout error:', err);
      return res.status(500).json({ error: 'Could not log you out.' });
    }
    req.session.destroy(() => {
      res.clearCookie('connect.sid');
      return res.json({ message: 'Logged out.' });
    });
  });
}

/**
 * GET /logout
 * Browser-friendly logout for the dashboards: destroys the session, clears
 * the cookie and redirects back to the home page (instead of returning JSON).
 */
export function logoutRedirect(req, res) {
  req.logout((err) => {
    if (err) console.error('[auth] logout error:', err);
    req.session.destroy(() => {
      res.clearCookie('connect.sid');
      return res.redirect('/');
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
