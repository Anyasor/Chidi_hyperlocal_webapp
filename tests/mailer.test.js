/**
 * LocalPros · tests/mailer.test.js
 * Unit tests for services/mailer.js: rendering (escaping, expiry, "ignore"
 * line, no link in the changed email), transport selection, and the production
 * refusal of the console transport. No real email is sent.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  escapeHtml,
  mailTransportName,
  renderPasswordChangedEmail,
  renderPasswordResetEmail,
  sendPasswordResetEmail,
} from "../services/mailer.js";
import { buildResetUrl } from "../lib/appUrl.js";

const ENV_KEYS = ["NODE_ENV", "MAIL_TRANSPORT", "MAIL_FROM", "SMTP_HOST", "APP_BASE_URL"];
function withEnv(overrides, fn) {
  const saved = {};
  for (const k of ENV_KEYS) saved[k] = process.env[k];
  for (const [k, v] of Object.entries(overrides)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    return fn();
  } finally {
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

async function withEnvAsync(overrides, fn) {
  const saved = {};
  for (const k of ENV_KEYS) saved[k] = process.env[k];
  for (const [k, v] of Object.entries(overrides)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    return await fn();
  } finally {
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

test("escapeHtml neutralises markup", () => {
  assert.equal(escapeHtml('<a href="x">&\'</a>'), "&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;");
});

test("reset email includes the link, expiry and the ignore line", () => {
  const url = "https://app.example.com/reset-password?token=abc123";
  const { subject, text, html } = renderPasswordResetEmail({ resetUrl: url, expiresMinutes: 45 });
  assert.match(subject, /Reset your LocalPros password/);
  assert.ok(text.includes(url), "plain text shows the raw link");
  assert.match(text, /expires in 45 minutes/);
  assert.match(text, /safely ignore this email/i);
  assert.ok(html.includes("https://app.example.com/reset-password?token=abc123"), "html link");
  assert.ok(!/<img/i.test(html), "no images");
  assert.ok(!/track|pixel/i.test(html), "no tracking");
});

test("reset email escapes unsafe characters in the URL", () => {
  const { html } = renderPasswordResetEmail({ resetUrl: 'https://x.test/r?t="><script>' });
  assert.ok(!html.includes("<script>"), "script tag escaped");
  assert.match(html, /&lt;script&gt;/);
});

test("changed-password email says to contact support and contains no link", () => {
  const { subject, text, html } = renderPasswordChangedEmail({ email: "ada@example.com" });
  assert.match(subject, /password was changed/i);
  assert.ok(text.includes("ada@example.com"));
  assert.match(text, /If this wasn't you, contact support immediately/i);
  assert.ok(!/https?:\/\//.test(text), "no link in the changed email");
  assert.ok(!/reset-password/.test(html), "no reset link in the changed email");
});

test("mailTransportName defaults to console and honours MAIL_TRANSPORT", () => {
  withEnv({ MAIL_TRANSPORT: undefined }, () => assert.equal(mailTransportName(), "console"));
  withEnv({ MAIL_TRANSPORT: "SMTP" }, () => assert.equal(mailTransportName(), "smtp"));
});

test("console transport prints the link outside production", async () => {
  const logs = [];
  const orig = console.info;
  console.info = (...args) => logs.push(args.join(" "));
  try {
    await withEnvAsync({ NODE_ENV: "test", MAIL_TRANSPORT: "console" }, async () => {
      const result = await sendPasswordResetEmail({
        to: "a@b.test",
        resetUrl: "https://app.test/reset-password?token=secret",
        expiresMinutes: 30,
      });
      assert.equal(result.delivered, true);
      assert.equal(result.transport, "console");
    });
  } finally {
    console.info = orig;
  }
  assert.ok(logs.some((l) => l.includes("token=secret")), "link printed in non-production");
});

test("console transport REFUSES to send in production and never prints the link", async () => {
  const infos = [];
  const errors = [];
  const origInfo = console.info;
  const origError = console.error;
  console.info = (...a) => infos.push(a.join(" "));
  console.error = (...a) => errors.push(a.join(" "));
  try {
    await withEnvAsync({ NODE_ENV: "production", MAIL_TRANSPORT: "console" }, async () => {
      const result = await sendPasswordResetEmail({
        to: "a@b.test",
        resetUrl: "https://app.test/reset-password?token=topsecret",
        expiresMinutes: 30,
      });
      assert.equal(result.delivered, false);
      assert.equal(result.reason, "console_transport_in_production");
    });
  } finally {
    console.info = origInfo;
    console.error = origError;
  }
  assert.ok(!infos.some((l) => l.includes("topsecret")), "link NOT printed in production");
  assert.ok(errors.some((l) => /refusing/i.test(l)), "a clear error is logged");
});

test("smtp transport without SMTP_HOST refuses instead of throwing", async () => {
  const origError = console.error;
  console.error = () => {};
  try {
    await withEnvAsync({ NODE_ENV: "test", MAIL_TRANSPORT: "smtp", SMTP_HOST: undefined }, async () => {
      const result = await sendPasswordResetEmail({
        to: "a@b.test",
        resetUrl: "https://app.test/reset-password?token=x",
      });
      assert.equal(result.delivered, false);
      assert.equal(result.reason, "smtp_not_configured");
    });
  } finally {
    console.error = origError;
  }
});

test("buildResetUrl uses APP_BASE_URL only (host-header injection is impossible)", () => {
  withEnv({ APP_BASE_URL: "https://localpros.example" }, () => {
    const url = buildResetUrl("tok-123");
    assert.equal(url, "https://localpros.example/reset-password?token=tok-123");
  });
});

test("buildResetUrl refuses when APP_BASE_URL is missing", () => {
  withEnv({ APP_BASE_URL: undefined }, () => {
    assert.throws(() => buildResetUrl("tok"), /APP_BASE_URL/);
  });
});
