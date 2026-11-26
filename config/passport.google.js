/**
 * LocalPros · config/passport.google.js
 * Google OAuth strategy (optional). Loaded only if configured.
 */
import passport from 'passport';
import passportGoogle from 'passport-google-oauth20';
import pool from './db.js';

const { Strategy: GoogleStrategy } = passportGoogle;

const googleEnabled = process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET;

if (googleEnabled) {
  const callbackURL =
    process.env.GOOGLE_CALLBACK_URL ||
    (process.env.APP_BASE_URL
      ? new URL('/auth/google/callback', process.env.APP_BASE_URL).toString()
      : '/auth/google/callback');

  passport.use(
    new GoogleStrategy(
      {
        clientID: process.env.GOOGLE_CLIENT_ID,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        callbackURL,
        passReqToCallback: true,
        state: true, // generate + verify a random CSRF state in the session
      },
      async (req, accessToken, refreshToken, profile, done) => {
        try {
          const email = (profile.emails && profile.emails[0] && profile.emails[0].value) || '';
          const normalizedEmail = email.toLowerCase();
          if (!normalizedEmail) {
            return done(null, false, { message: 'Google account has no email.' });
          }

          let result = await pool.query(
            `SELECT id, first_name, last_name, email, phone, role
             FROM users
             WHERE email = $1
             LIMIT 1`,
            [normalizedEmail]
          );

          if (result.rows.length) {
            return done(null, result.rows[0]);
          }

          const firstName = profile.name?.givenName || profile.displayName?.split(' ')[0] || '';
          const lastName =
            profile.name?.familyName ||
            (profile.displayName?.split(' ').slice(1).join(' ')) ||
            '';

          const role =
            req.session && req.session.oauthRole === 'provider' ? 'provider' : 'customer';

          result = await pool.query(
            `INSERT INTO users (first_name, last_name, email, role)
             VALUES ($1, $2, $3, $4)
             RETURNING id, first_name, last_name, email, phone, role`,
            [firstName, lastName, normalizedEmail, role]
          );

          return done(null, result.rows[0]);
        } catch (error) {
          return done(error);
        }
      }
    )
  );
}
