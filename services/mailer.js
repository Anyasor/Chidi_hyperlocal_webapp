/**
 * LocalPros · services/mailer.js
 * ---------------------------------------------------------------------------
 * A tiny transactional-email interface for the password-reset flow.
 *
 *   sendPasswordResetEmail({ to, resetUrl, expiresMinutes })
 *   sendPasswordChangedEmail({ to })
 *
 * Transports (selected by MAIL_TRANSPORT):
 *   • "console" — development only. Prints the message (including the reset
 *     link) to the server log. NEVER allowed in production.
 *   • "smtp"    — real delivery via nodemailer + SMTP_* / MAIL_FROM.
 *
 * Safety:
 *   • In production, MAIL_TRANSPORT unset or "console" makes every send REFUSE
 *     and log a clear error — links are never silently printed.
 *   • Sending never throws into the request path, and failures are logged
 *     without the token/body.
 *   • Email content is plain text + simple HTML, with no remote images or
 *     tracking, and every interpolated value is HTML-escaped.
 */
export const DEFAULT_RESET_EXPIRY_MINUTES = 30;
const APP_NAME = "LocalPros";

/* ------------------------------------------------------------------ config */

/** Resolved transport name (defaults to "console"; production refuses it). */
export function mailTransportName(env = process.env) {
  const raw = String(env.MAIL_TRANSPORT || "").trim().toLowerCase();
  return raw || "console";
}

/** SMTP connection settings from the environment. */
export function smtpConfig(env = process.env) {
  const port = Number(env.SMTP_PORT || 587);
  return {
    host: String(env.SMTP_HOST || "").trim(),
    port: Number.isFinite(port) ? port : 587,
    secure: env.SMTP_SECURE === "true" || port === 465,
    user: env.SMTP_USER || "",
    pass: env.SMTP_PASSWORD || "",
  };
}

/** From address for outgoing mail. */
export function mailFrom(env = process.env) {
  return String(env.MAIL_FROM || "").trim() || `${APP_NAME} <no-reply@localhost>`;
}

/* ----------------------------------------------------------------- content */

/** Minimal HTML escaping for values interpolated into email HTML. */
export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Render the "reset your password" email.
 * @returns {{subject: string, text: string, html: string}}
 */
export function renderPasswordResetEmail({ resetUrl, expiresMinutes = DEFAULT_RESET_EXPIRY_MINUTES }) {
  const minutes = Number(expiresMinutes) > 0 ? Number(expiresMinutes) : DEFAULT_RESET_EXPIRY_MINUTES;
  const url = String(resetUrl);
  const safeUrl = escapeHtml(url);

  const subject = `Reset your ${APP_NAME} password`;
  const text = [
    "Hi,",
    "",
    `We received a request to reset the password for your ${APP_NAME} account.`,
    "",
    `Open this link to choose a new password (expires in ${minutes} minutes):`,
    url,
    "",
    "If you didn't request this, you can safely ignore this email — your password will not change.",
    "",
    `— ${APP_NAME}`,
  ].join("\n");

  const html =
    `<p>Hi,</p>` +
    `<p>We received a request to reset the password for your ${APP_NAME} account.</p>` +
    `<p><a href="${safeUrl}">Choose a new password</a> (expires in ${minutes} minutes).</p>` +
    `<p>If the button does not work, copy and paste this link into your browser:<br>` +
    `<span>${safeUrl}</span></p>` +
    `<p>If you didn't request this, you can safely ignore this email — your password will not change.</p>` +
    `<p>— ${APP_NAME}</p>`;

  return { subject, text, html };
}

/**
 * Render the "your password was changed" email (no link inside).
 * @returns {{subject: string, text: string, html: string}}
 */
export function renderPasswordChangedEmail({ email } = {}) {
  const who = email ? ` (${email})` : "";
  const safeWho = escapeHtml(email || "");

  const subject = `Your ${APP_NAME} password was changed`;
  const text = [
    "Hi,",
    "",
    `The password for your ${APP_NAME} account${who} was just changed.`,
    "",
    "If this wasn't you, contact support immediately.",
    "",
    `— ${APP_NAME}`,
  ].join("\n");

  const html =
    `<p>Hi,</p>` +
    `<p>The password for your ${APP_NAME} account${email ? ` (<span>${safeWho}</span>)` : ""} was just changed.</p>` +
    `<p>If this wasn't you, contact support immediately.</p>` +
    `<p>— ${APP_NAME}</p>`;

  return { subject, text, html };
}

/* ---------------------------------------------------------------- delivery */

function deliverConsole(message) {
  if (process.env.NODE_ENV === "production") {
    console.error(
      '[mail] Refusing to send: MAIL_TRANSPORT is "console" in production. ' +
        "Set MAIL_TRANSPORT=smtp and SMTP_*/MAIL_FROM. " +
        "The message was NOT sent and its link was NOT printed."
    );
    return { delivered: false, transport: "console", reason: "console_transport_in_production" };
  }
  console.info(
    `[mail] (console transport) to=${message.to} subject="${message.subject}"\n${message.text}`
  );
  return { delivered: true, transport: "console" };
}

async function deliverSmtp(message) {
  const config = smtpConfig();
  if (!config.host) {
    console.error("[mail] SMTP_HOST is not configured; message not sent.");
    return { delivered: false, transport: "smtp", reason: "smtp_not_configured" };
  }

  const { default: nodemailer } = await import("nodemailer");
  const transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: config.user ? { user: config.user, pass: config.pass } : undefined,
  });

  const info = await transporter.sendMail({
    from: mailFrom(),
    to: message.to,
    subject: message.subject,
    text: message.text,
    html: message.html,
  });
  return { delivered: true, transport: "smtp", messageId: info.messageId };
}

async function deliver(message) {
  switch (mailTransportName()) {
    case "smtp":
      return deliverSmtp(message);
    case "console":
      return deliverConsole(message);
    default:
      console.error(
        `[mail] Unknown MAIL_TRANSPORT "${mailTransportName()}"; message not sent.`
      );
      return { delivered: false, transport: mailTransportName(), reason: "unknown_transport" };
  }
}

/**
 * Send without ever throwing into the caller (the HTTP response must not depend
 * on email success) and without logging the token/body on failure.
 */
async function safeDeliver(message) {
  try {
    return await deliver(message);
  } catch (error) {
    console.error(`[mail] delivery failed (${error?.name || "Error"}): ${error?.message || "unknown"}`);
    return { delivered: false, reason: "send_error" };
  }
}

/* -------------------------------------------------------------- public API */

/** @param {{to: string, resetUrl: string, expiresMinutes?: number}} params */
export async function sendPasswordResetEmail({ to, resetUrl, expiresMinutes }) {
  const { subject, text, html } = renderPasswordResetEmail({ resetUrl, expiresMinutes });
  return safeDeliver({ to, subject, text, html });
}

/** @param {{to: string}} params */
export async function sendPasswordChangedEmail({ to }) {
  const { subject, text, html } = renderPasswordChangedEmail({ email: to });
  return safeDeliver({ to, subject, text, html });
}
