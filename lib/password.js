/**
 * LocalPros · lib/password.js
 * ---------------------------------------------------------------------------
 * The ONE place password rules and hashing live — used by signup AND password
 * reset, so the two can never drift.
 *
 * Rules:
 *   • at least 8 characters,
 *   • at most 72 BYTES (bcrypt silently truncates beyond 72 bytes, so we
 *     reject longer input with a clear message instead),
 *   • must differ from the account's email address.
 *
 * Hashing uses the same bcrypt cost (10 rounds) as before.
 */
import bcrypt from "bcrypt";

export const SALT_ROUNDS = 10;
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_BYTES = 72;

/**
 * A real bcrypt hash (of a throwaway string). Comparing against it makes the
 * "account not found" path cost the same as a real compare, so response timing
 * does not reveal whether an account exists.
 */
export const DUMMY_PASSWORD_HASH =
  "$2b$10$92ZCbITQ0lkL97VwUrUjle8BngDAVs1u3OWK0DWmc1q6.dSx8izTK";

/** UTF-8 byte length — what bcrypt actually limits. */
export function passwordByteLength(password) {
  return Buffer.byteLength(String(password ?? ""), "utf8");
}

/**
 * Validate a candidate password.
 * @param {unknown} password
 * @param {{email?: string}} [options]
 * @returns {{ok: true} | {ok: false, error: string}}
 */
export function validatePassword(password, { email } = {}) {
  const value = String(password ?? "");

  if (value.length < MIN_PASSWORD_LENGTH) {
    return { ok: false, error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.` };
  }
  if (passwordByteLength(value) > MAX_PASSWORD_BYTES) {
    return {
      ok: false,
      error: `Password is too long (maximum ${MAX_PASSWORD_BYTES} bytes).`,
    };
  }
  if (email && value.trim().toLowerCase() === String(email).trim().toLowerCase()) {
    return { ok: false, error: "Password must be different from your email address." };
  }
  return { ok: true };
}

/** Hash a password with the project's bcrypt settings. */
export function hashPassword(password) {
  return bcrypt.hash(String(password), SALT_ROUNDS);
}

/** Verify a password against a stored bcrypt hash. */
export function verifyPassword(password, hash) {
  return bcrypt.compare(String(password), String(hash));
}
