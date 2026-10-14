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
import bcrypt from 'bcrypt';
import pool from './db.js';

const { Strategy: LocalStrategy } = passportLocal;

// A real bcrypt hash (of a random throwaway string) used to run a compare even
// when the account does not exist, so login timing does not reveal whether an
// email/phone is registered.
const DUMMY_PASSWORD_HASH =
  '$2b$10$92ZCbITQ0lkL97VwUrUjle8BngDAVs1u3OWK0DWmc1q6.dSx8izTK';

passport.use(
  new LocalStrategy(
    { usernameField: 'identity', passwordField: 'password' },
    async (identity, password, done) => {
      try {
        const id = String(identity || '').trim();
        if (!id || !password) {
          return done(null, false, { message: 'Enter your email/phone and password.' });
        }

        const result = await pool.query(
          `SELECT id, first_name, last_name, email, phone, role, password_hash
           FROM users
           WHERE email = $1 OR phone = $2
           LIMIT 1`,
          [id.toLowerCase(), id]
        );

        const user = result.rows[0];
        if (!user || !user.password_hash) {
          // Equalise timing with the "user found" branch (avoids user enumeration).
          await bcrypt.compare(String(password), DUMMY_PASSWORD_HASH);
          return done(null, false, { message: 'Invalid email/phone or password.' });
        }

        const valid = await bcrypt.compare(String(password), user.password_hash);
        if (!valid) {
          return done(null, false, { message: 'Invalid email/phone or password.' });
        }

        delete user.password_hash;
        return done(null, user);
      } catch (error) {
        return done(error);
      }
    }
  )
);

// Store only the user id in the session.
passport.serializeUser((user, done) => done(null, user.id));

// Rehydrate req.user from the database on each request.
passport.deserializeUser(async (id, done) => {
  try {
    const result = await pool.query(
      `SELECT id, first_name, last_name, email, phone, role
       FROM users
       WHERE id = $1`,
      [id]
    );
    return done(null, result.rows[0] || false);
  } catch (error) {
    return done(error);
  }
});

export default passport;
