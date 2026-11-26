/**
 * LocalPros · services/authService.js
 * ---------------------------------------------------------------------------
 * Credential verification shared by the Passport local strategy.
 *
 * Extracted so the "deactivated accounts cannot log in" rule can be tested
 * directly and so nothing else duplicates the bcrypt + deactivated_at checks.
 */
import bcrypt from "bcrypt";
import pool from "../config/db.js";

// Real bcrypt hash (of a random throwaway string) so a compare always runs,
// keeping login timing independent of whether the account exists.
const DUMMY_PASSWORD_HASH =
  "$2b$10$92ZCbITQ0lkL97VwUrUjle8BngDAVs1u3OWK0DWmc1q6.dSx8izTK";

const LOGIN_COLUMNS =
  "id, first_name, last_name, email, phone, role, password_hash, deactivated_at";

/**
 * Look the account up by email or phone. A database that predates the
 * deactivation migration (undefined_column, 42703) must still allow logins, so
 * we transparently fall back to the column-free query.
 */
async function findAccount(identity, db = pool) {
  try {
    const result = await db.query(
      `SELECT ${LOGIN_COLUMNS}
         FROM users
        WHERE email = $1 OR phone = $2
        LIMIT 1`,
      [identity.toLowerCase(), identity]
    );
    return result.rows[0] || null;
  } catch (error) {
    if (error && error.code === "42703") {
      const result = await db.query(
        `SELECT id, first_name, last_name, email, phone, role, password_hash
           FROM users
          WHERE email = $1 OR phone = $2
          LIMIT 1`,
        [identity.toLowerCase(), identity]
      );
      return result.rows[0] || null;
    }
    throw error;
  }
}

/**
 * Verify an email/phone + password pair.
 *
 * @returns {Promise<{ok: true, user: object} | {ok: false, message: string}>}
 */
export async function verifyLocalCredentials(identity, password, db = pool) {
  const id = String(identity || "").trim();
  if (!id || !password) {
    return { ok: false, message: "Enter your email/phone and password." };
  }

  const user = await findAccount(id, db);

  if (!user || !user.password_hash) {
    await bcrypt.compare(String(password), DUMMY_PASSWORD_HASH);
    return { ok: false, message: "Invalid email/phone or password." };
  }

  const valid = await bcrypt.compare(String(password), user.password_hash);
  if (!valid) {
    return { ok: false, message: "Invalid email/phone or password." };
  }

  if (user.deactivated_at) {
    return { ok: false, message: "This account has been deactivated." };
  }

  delete user.password_hash;
  delete user.deactivated_at;
  return { ok: true, user };
}
