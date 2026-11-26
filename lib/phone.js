/**
 * LocalPros · lib/phone.js
 * ---------------------------------------------------------------------------
 * Nigerian phone normalization for WhatsApp deep links.
 *
 * WhatsApp expects the country code WITHOUT the leading `+`:
 *   0801 234 5678  →  2348012345678
 *   +234 801 234 5678 → 2348012345678
 *
 * Invalid / non-Nigerian values return null so the UI can hide the fallback
 * button instead of building a broken link.
 */

/**
 * Normalize a Nigerian phone number to `234...` digits only.
 * @param {unknown} value
 * @returns {string|null}
 */
export function normalizeNigerianPhone(value) {
  const raw = String(value == null ? "" : value).trim();
  if (!raw) return null;

  let digits = raw.replace(/\D/g, "");
  if (!digits) return null;

  if (digits.startsWith("234")) {
    // Already international — keep the 13-digit Nigerian form.
    digits = digits.slice(0, 13);
  } else if (digits.startsWith("0")) {
    // 080... → 23480...
    digits = `234${digits.slice(1)}`;
  } else if (/^\d{10}$/.test(digits)) {
    // 8012345678 → 2348012345678
    digits = `234${digits}`;
  } else {
    return null;
  }

  return /^234\d{10}$/.test(digits) ? digits : null;
}

/**
 * Build a wa.me URL for a Nigerian phone number.
 * @param {unknown} value
 * @returns {string|null}
 */
export function toWhatsAppUrl(value) {
  const normalized = normalizeNigerianPhone(value);
  return normalized ? `https://wa.me/${normalized}` : null;
}

/**
 * Build a tel: link for a Nigerian phone number.
 * @param {unknown} value
 * @returns {string|null}
 */
export function toTelUrl(value) {
  const normalized = normalizeNigerianPhone(value);
  return normalized ? `tel:+${normalized}` : null;
}
