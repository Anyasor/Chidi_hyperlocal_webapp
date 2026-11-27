/**
 * LocalPros · controllers/passwordResetController.js
 * ---------------------------------------------------------------------------
 * The "forgot password" / "reset password" HTTP handlers.
 *
 * Threat model notes:
 *   • The forgot-password response is byte-for-byte identical whether or not
 *     the account exists, and the work done is equalised with a dummy bcrypt
 *     compare so timing does not leak account existence. The email send is
 *     queued (never awaited in the request path) and never affects the response.
 *   • The reset page never reveals whether a token is unknown, expired or used.
 *   • Reset links come from APP_BASE_URL (lib/appUrl.js), never from request
 *     headers. Request URLs containing the token are never logged.
 */
import bcrypt from "bcrypt";
import pool from "../config/db.js";
import { DUMMY_PASSWORD_HASH, hashPassword, validatePassword } from "../lib/password.js";
import { isValidEmail, normalizeEmail } from "../lib/email.js";
import { appBaseUrl, buildResetUrl } from "../lib/appUrl.js";
import {
  createResetToken,
  findTokenByRaw,
  resetPassword,
  resetTtlMinutes,
} from "../services/passwordReset.js";
import {
  sendPasswordChangedEmail,
  sendPasswordResetEmail,
} from "../services/mailer.js";

export const GENERIC_MESSAGE =
  "If an account exists for that email, we've sent reset instructions.";
export const INVALID_LINK_MESSAGE = "This password reset link is invalid or has expired.";

/* ------------------------------------------------------------------ helpers */

/** Never let a token-bearing page be cached or leaked through Referer. */
function setNoStore(res) {
  res.set("Cache-Control", "no-store");
  res.set("Referrer-Policy", "no-referrer");
}

/** True for JSON/fetch clients (they get the generic JSON message). */
function wantsJson(req) {
  if (typeof req.is === "function" && req.is("application/json")) return true;
  if (req.xhr) return true;
  const accept = String(req.headers.accept || "");
  return accept.includes("application/json") && !accept.includes("text/html");
}

function clientIp(req) {
  return req.ip || (req.socket && req.socket.remoteAddress) || null;
}

/** Queue background work so it never delays or fails the HTTP response. */
function queue(task) {
  setImmediate(() => {
    Promise.resolve()
      .then(task)
      .catch((error) => {
        // Log without the token/body.
        console.error(`[password-reset] background task failed: ${error?.message || error}`);
      });
  });
}

/** Build the reset URL from config only (dev falls back to localhost). */
function resetUrlFor(token) {
  if (appBaseUrl()) return buildResetUrl(token);
  if (process.env.NODE_ENV === "production") {
    throw new Error("APP_BASE_URL is not configured.");
  }
  const url = new URL("/reset-password", `http://localhost:${process.env.PORT || 3000}`);
  url.searchParams.set("token", token);
  return url.toString();
}

/** Locals for both GET and validation-error re-renders of /forgot-password. */
function forgotPageLocals({ sent = false, error = "", email = "" } = {}) {
  return {
    title: "Forgot password — LocalPros",
    metaDescription: "Reset your LocalPros password.",
    sent,
    error,
    email,
  };
}

async function findUserByEmail(email) {
  const result = await pool.query(
    "SELECT id, email, password_hash FROM users WHERE lower(email) = $1 LIMIT 1",
    [normalizeEmail(email)]
  );
  return result.rows[0] || null;
}

async function findUserById(id) {
  const result = await pool.query(
    "SELECT id, email, role FROM users WHERE id = $1 LIMIT 1",
    [id]
  );
  return result.rows[0] || null;
}

/* -------------------------------------------------------------------- pages */

/** GET /forgot-password */
export function getForgotPassword(req, res) {
  setNoStore(res);
  res.render("forgot-password", forgotPageLocals({ sent: req.query.sent === "1" }));
}

/** GET /reset-password?token=… — validates without consuming. */
export async function getResetPassword(req, res, next) {
  try {
    setNoStore(res);
    const token = typeof req.query.token === "string" ? req.query.token : "";
    const row = token ? await findTokenByRaw(token) : null;

    res.render("reset-password", {
      title: "Reset password — LocalPros",
      metaDescription: "Choose a new password for your LocalPros account.",
      valid: Boolean(row),
      token: row ? token : "",
      error: null,
    });
  } catch (error) {
    next(error);
  }
}

/* ---------------------------------------------------------------- requests */

/** POST /forgot-password — always the same generic answer. */
export async function postForgotPassword(req, res, next) {
  try {
    setNoStore(res);
    const rawEmail =
      req.body && typeof req.body.email === "string" ? req.body.email : "";
    const email = normalizeEmail(rawEmail);

    if (!isValidEmail(email)) {
      // Same dummy work as the unknown-account path, but a clear validation
      // error. This reveals nothing about whether an account exists.
      await bcrypt.compare(email, DUMMY_PASSWORD_HASH);
      const message = "Enter a valid email address.";
      if (wantsJson(req)) return res.status(400).json({ error: message });
      return res.status(400).render(
        "forgot-password",
        forgotPageLocals({ error: message, email: rawEmail })
      );
    }

    const user = await findUserByEmail(email);
    if (user && user.password_hash) {
      const ttl = resetTtlMinutes();
      const { token } = await createResetToken({
        userId: user.id,
        ip: clientIp(req),
        userAgent: req.headers["user-agent"],
      });
      if (token) {
        const resetUrl = resetUrlFor(token);
        queue(() =>
          sendPasswordResetEmail({ to: user.email, resetUrl, expiresMinutes: ttl })
        );
      }
    } else {
      // Unknown account / no password set: do comparable work (dummy hash)
      // so the response time matches the "account exists" path.
      await bcrypt.compare(email, DUMMY_PASSWORD_HASH);
    }

    if (wantsJson(req)) {
      return res.status(200).json({ message: GENERIC_MESSAGE });
    }
    return res.redirect(303, "/forgot-password?sent=1");
  } catch (error) {
    next(error);
  }
}

/** POST /reset-password — validate, change password, consume token. */
export async function postResetPassword(req, res, next) {
  try {
    const token = typeof req.body.token === "string" ? req.body.token : "";
    const password = req.body.password;
    const confirmPassword = req.body.confirmPassword;

    const row = token ? await findTokenByRaw(token) : null;
    if (!row) return invalidLink(req, res);

    const user = await findUserById(row.user_id);
    if (!user) return invalidLink(req, res);

    const fail = (message) => {
      if (wantsJson(req)) return res.status(400).json({ error: message });
      return res.status(400).render("reset-password", {
        title: "Reset password — LocalPros",
        valid: true,
        token,
        error: message,
      });
    };

    if (typeof password !== "string" || password.length === 0) {
      return fail("Please choose a new password.");
    }
    if (password !== confirmPassword) {
      return fail("Passwords do not match.");
    }
    const check = validatePassword(password, { email: user.email });
    if (!check.ok) return fail(check.error);

    const newPasswordHash = await hashPassword(password);
    const result = await resetPassword({ rawToken: token, newPasswordHash });
    if (!result.ok) return invalidLink(req, res);

    // Structured audit log: event + user id + ip. No token, no password.
    console.info(
      JSON.stringify({
        event: "password_reset",
        userId: result.user.id,
        ip: clientIp(req),
        sessionsInvalidated: result.sessionsDeleted,
        at: new Date().toISOString(),
      })
    );

    // Notify the account owner (queued; failure never affects the response).
    queue(() => sendPasswordChangedEmail({ to: result.user.email }));

    // Do NOT log the user in. Destroy their current session, if any.
    await new Promise((resolve) => {
      if (req.session && typeof req.session.destroy === "function") {
        req.session.destroy(() => resolve());
      } else {
        resolve();
      }
    });

    if (wantsJson(req)) {
      return res.json({ ok: true, redirect: "/login?reset=success" });
    }
    return res.redirect(303, "/login?reset=success");
  } catch (error) {
    next(error);
  }
}

/* ----------------------------------------------------------------- helpers */

/** The single "invalid or expired" outcome — same for unknown/expired/used. */
function invalidLink(req, res) {
  if (wantsJson(req)) {
    return res.status(400).json({ error: INVALID_LINK_MESSAGE, invalidToken: true });
  }
  return res.status(200).render("reset-password", {
    title: "Reset password — LocalPros",
    valid: false,
    token: "",
    error: null,
  });
}
