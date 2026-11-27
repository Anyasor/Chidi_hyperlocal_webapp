/** LocalPros · tests/forgotPasswordCss.test.js — shared auth styling guard. */
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const cssPath = path.join(here, "..", "public", "css", "forgot-password.css");
const viewPath = path.join(here, "..", "views", "forgot-password.ejs");

test("forgot-password uses shared auth styles, not the undefined purple theme", async () => {
  const css = await readFile(cssPath, "utf8");
  const view = await readFile(viewPath, "utf8");

  assert.ok(!css.includes("--fp-purple"), "no undefined button variables");
  assert.match(css, /btn-auth--secondary/, "secondary button has its own hover style");
  assert.match(view, /css\/auth\.css/, "shared auth styles are loaded");
  assert.match(view, /css\/forgot-password\.css/, "page-specific tweaks are loaded");
  assert.match(view, /class="auth-card"/, "uses the shared auth card");
  assert.match(view, /hideBookCta: true/, "booking CTA is hidden");
});
