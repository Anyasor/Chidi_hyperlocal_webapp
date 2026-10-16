/**
 * LocalPros · lib/money.js
 * ---------------------------------------------------------------------------
 * The ONE place money is represented, parsed and formatted.
 *
 * Rules (Phase 2):
 *   • Money is stored and passed around as an INTEGER number of kobo.
 *     1 naira = 100 kobo. There is no floating-point money anywhere.
 *   • `formatNaira(kobo)` is the single kobo → Naira display string helper.
 *   • `parseNairaToKobo(input)` converts a user-entered Naira string/number to
 *     integer kobo using integer arithmetic only (no `* 100` on a float).
 */

/** Kobo in one Naira. */
export const KOBO_PER_NAIRA = 100;

const NAIRA_INPUT_RE = /^-?\d+(\.\d{1,2})?$/;

/**
 * Parse a user-entered Naira amount into integer kobo.
 *
 * Accepts "18,000", "₦18 000", "18000", "18000.50" and numeric equivalents.
 * The fractional part is limited to 2 digits (kobo). Returns `null` when the
 * input is not a valid amount, rather than guessing.
 *
 * @param {string|number|null|undefined} input
 * @returns {number|null} integer kobo, or null when invalid
 */
export function parseNairaToKobo(input) {
  if (input === null || input === undefined) return null;

  const cleaned = String(input).trim().replace(/[\s,₦]/g, "");
  if (!NAIRA_INPUT_RE.test(cleaned)) return null;

  const negative = cleaned.startsWith("-");
  const [whole, fraction = ""] = (negative ? cleaned.slice(1) : cleaned).split(".");
  const koboPart = Number((fraction + "00").slice(0, 2));

  const kobo = Number(whole) * KOBO_PER_NAIRA + koboPart;
  if (!Number.isSafeInteger(kobo)) return null;

  return negative ? -kobo : kobo;
}

/**
 * Convert an integer Naira amount to integer kobo.
 * @param {number} naira
 * @returns {number}
 */
export function nairaToKobo(naira) {
  return Math.round(naira * KOBO_PER_NAIRA);
}

/**
 * Format integer kobo as a Naira display string, e.g. 1800000 → "₦18,000".
 * Uses integer math; kobo remainders are shown as two decimals ("₦18,000.50").
 *
 * @param {number|string|null|undefined} kobo
 * @returns {string} "" for null/undefined/invalid input
 */
export function formatNaira(kobo) {
  if (kobo === null || kobo === undefined || kobo === "") return "";

  const value = Number(kobo);
  if (!Number.isFinite(value)) return "";

  const sign = value < 0 ? "-" : "";
  const absolute = Math.abs(Math.trunc(value));
  const whole = Math.floor(absolute / KOBO_PER_NAIRA);
  const remainder = absolute % KOBO_PER_NAIRA;
  const grouped = whole.toLocaleString("en-NG");

  return remainder === 0
    ? `${sign}₦${grouped}`
    : `${sign}₦${grouped}.${String(remainder).padStart(2, "0")}`;
}

/**
 * Format a budget range in kobo, e.g. "₦18,000 – ₦25,000" or "₦18,000 flat".
 *
 * @param {number|null} minKobo
 * @param {number|null} maxKobo
 * @returns {string}
 */
export function formatNairaRange(minKobo, maxKobo) {
  const min = formatNaira(minKobo);
  if (maxKobo === null || maxKobo === undefined || Number(maxKobo) === Number(minKobo)) {
    return min ? `${min} flat` : "";
  }
  return `${min} – ${formatNaira(maxKobo)}`;
}
