/**
 * LocalPros · config/passport.js
 * Passport configuration using the local strategy (email/phone + password).
 *
 * Passwords are verified against the bcrypt hash stored in users.password_hash
 * (hashed at signup with 10 salt rounds). Sessions are persisted via
 * express-session; passport stores the user id in the session cookie.
 */
import passport from 'passport';
import passportLocal from 'passport-local';
import pool from './db.js';
import { verifyLocalCredentials } from '../services/authService.js';
import './passport.google.js';

const { Strategy: LocalStrategy } = passportLocal;

passport.use(
  new LocalStrategy(
    { usernameField: 'identity', passwordField: 'password' },
    async (identity, password, done) => {
      try {
        // Timing-safe lookup + bcrypt compare + deactivated check live in the
        // service so they can be tested without booting Passport.
        const result = await verifyLocalCredentials(identity, password);
        if (!result.ok) {
          return done(null, false, { message: result.message });
        }
        return done(null, result.user);
      } catch (error) {
        return done(error);
      }
    }
  )
);

// Store only the user id in the session.
passport.serializeUser((user, done) => done(null, user.id));

// Rehydrate req.user from the database on each request. A deactivated account
// no longer rehydrates, so ending the session is enough to lock it out.
passport.deserializeUser(async (id, done) => {
  try {
    const result = await pool.query(
      `SELECT id, first_name, last_name, email, phone, role
       FROM users
       WHERE id = $1 AND deactivated_at IS NULL`,
      [id]
    );
    return done(null, result.rows[0] || false);
  } catch (error) {
    // Undefined column (42703): the deactivation migration has not run yet.
    // Fall back so a pre-migration database does not lock every user out.
    if (error && error.code === '42703') {
      try {
        const result = await pool.query(
          `SELECT id, first_name, last_name, email, phone, role
           FROM users
           WHERE id = $1`,
          [id]
        );
        return done(null, result.rows[0] || false);
      } catch (fallbackError) {
        return done(fallbackError);
      }
    }
    return done(error);
  }
});

export default passport;
