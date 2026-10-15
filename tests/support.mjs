/**
 * LocalPros · tests/support.mjs
 * Shared test helpers: boot the Express app on an ephemeral port and provide a
 * tiny cookie-jar fetch client. No third-party test tooling (node:test only).
 */
import { once } from "node:events";

let cached = null;

/**
 * Import the app and listen on a random port. Environment is set *before* the
 * first import so the session store falls back to memory (no DB) and the
 * CSRF/session secrets are deterministic.
 *
 * @param {Record<string,string>} [env] extra env vars applied before import
 * @returns {Promise<{ base: string, close: () => Promise<void> }>}
 */
export async function startApp(env = {}) {
  if (cached) return cached;

  process.env.NODE_ENV = process.env.NODE_ENV || "test";
  process.env.SESSION_SECRET =
    process.env.SESSION_SECRET || "test-session-secret-0123456789-abcdef";
  for (const [key, value] of Object.entries(env)) process.env[key] = value;

  const { app } = await import("../server.js");
  const server = app.listen(0);
  await once(server, "listening");

  cached = {
    base: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
  return cached;
}

/**
 * A `fetch` wrapper that remembers Set-Cookie values and resends them, so a
 * test can keep a session + CSRF cookie across requests. Redirects are not
 * followed by default (so status/location can be asserted).
 *
 * @param {string} base
 */
export function makeClient(base) {
  const jar = new Map();
  return async function cfetch(path, opts = {}) {
    const headers = { ...(opts.headers || {}) };
    if (jar.size) {
      headers.Cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    }
    const res = await fetch(base + path, { redirect: "manual", ...opts, headers });
    for (const cookie of res.headers.getSetCookie()) {
      const [pair] = cookie.split(";");
      const eq = pair.indexOf("=");
      if (eq > 0) jar.set(pair.slice(0, eq), pair.slice(eq + 1));
    }
    return res;
  };
}

/** Pull the CSRF token out of a rendered page's <meta> tag. */
export function extractCsrfToken(html) {
  const match = html.match(/name="csrf-token" content="([^"]*)"/);
  return match ? match[1] : "";
}
