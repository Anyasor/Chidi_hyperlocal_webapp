/**
 * LocalPros · lib/appUrl.js
 * ---------------------------------------------------------------------------
 * The application's public base URL and the password-reset link builder.
 *
 * Reset links are built ONLY from the APP_BASE_URL environment variable — never
 * from the request's Host / X-Forwarded-Host headers — so a spoofed Host header
 * cannot poison the emailed link (host-header injection).
 */

/** Parse APP_BASE_URL, or null when unset/invalid. */
export function appBaseUrl() {
  const raw = String(process.env.APP_BASE_URL || "").trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url;
  } catch {
    return null;
  }
}

/**
 * Absolute reset URL for a raw token.
 * @param {string} token
 * @returns {string}
 */
export function buildResetUrl(token) {
  const base = appBaseUrl();
  if (!base) {
    throw new Error("APP_BASE_URL is not configured; cannot build the reset link.");
  }
  const url = new URL("/reset-password", base);
  url.searchParams.set("token", String(token));
  return url.toString();
}

/**
 * Boot guard. In production APP_BASE_URL must be present and use https;
 * elsewhere it is optional (dev links fall back to localhost).
 * @param {NodeJS.ProcessEnv} [env]
 */
export function assertAppBaseUrl(env = process.env) {
  if (env.NODE_ENV !== "production") return;
  const base = appBaseUrl();
  if (!base) {
    throw new Error(
      "APP_BASE_URL must be set to an absolute URL in production (used to build password-reset links)."
    );
  }
  if (base.protocol !== "https:") {
    throw new Error("APP_BASE_URL must use https in production.");
  }
}
