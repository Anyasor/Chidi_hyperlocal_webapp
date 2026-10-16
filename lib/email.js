/**
 * LocalPros · lib/email.js
 * One place for email normalization + format checking, shared by the auth
 * controllers and the mail rate limiter so their notion of "the same email"
 * can never diverge.
 */

/** Trim + lowercase (the key used for lookups and the per-email rate limit). */
export function normalizeEmail(value) {
  return String(value ?? "").trim().toLowerCase();
}

/** Pragmatic address check — the authoritative check is delivery itself. */
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isValidEmail(value) {
  return EMAIL_RE.test(normalizeEmail(value));
}
