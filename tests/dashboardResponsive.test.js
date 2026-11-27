/**
 * LocalPros · tests/dashboardResponsive.test.js
 * ---------------------------------------------------------------------------
 * Static guards for the two dashboard cards that must reflow on phones:
 *   * provider Active Jobs schedule items
 *   * customer provider-detail / favorite-specialist cards
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const css = fs.readFileSync(
  path.join(here, "..", "public", "css", "dashboard.css"),
  "utf8"
);

test("provider Active Jobs reflow below 768px", () => {
  assert.match(
    css,
    /@media \(max-width: 767\.98px\)[\s\S]*?\.schedule-item\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s*auto/,
    "time + status share one row while the details span the card"
  );
  assert.match(
    css,
    /\.schedule-item__actions\s*\{[^}]*width:\s*100%/,
    "the action row uses the full card width"
  );
  assert.match(
    css,
    /\.schedule-item__actions \.btn\s*\{[^}]*flex:\s*1 1 auto/,
    "action buttons wrap instead of overflowing"
  );
});

test("customer provider cards reflow below 768px", () => {
  assert.match(
    css,
    /@media \(max-width: 767\.98px\)[\s\S]*?\.pro-line\s*\{[^}]*flex-wrap:\s*wrap/,
    "provider details and actions can wrap"
  );
  assert.match(
    css,
    /\.pro-line__actions\s*\{[^}]*width:\s*100%/,
    "call buttons drop to their own row"
  );
});

test("favorite specialist cards are full-width on phones", () => {
  assert.match(
    css,
    /@media \(max-width: 575\.98px\)[\s\S]*?\.fav-grid\s*\{[^}]*grid-template-columns:\s*1fr/
  );
  assert.match(css, /\.prov-card \.btn\s*\{[^}]*width:\s*100%/);
});
