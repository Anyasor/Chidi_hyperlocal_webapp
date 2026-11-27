/**
 * LocalPros · tests/footerAlignment.test.js
 * ---------------------------------------------------------------------------
 * Static guards for mobile footer alignment:
 *   * the homepage footer stacks and centres its brand, links and legal row
 *   * the shared compact footer keeps its links/copy centred on phones
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, "..");
const readProject = (relative) =>
  fs.readFileSync(path.join(projectRoot, relative), "utf8");

test("the homepage footer is centred on phones", () => {
  const css = readProject("public/css/styles.css");

  assert.match(
    css,
    /@media \(max-width: 639\.98px\)[\s\S]*?\.footer-grid\s*\{[^}]*text-align:\s*center/,
    "footer columns centre their content"
  );
  assert.match(
    css,
    /\.footer-brand\s*\{[^}]*align-items:\s*center/,
    "brand, description and install button share a centred stack"
  );
  assert.match(
    css,
    /\.footer-bottom\s*\{[^}]*flex-direction:\s*column[^}]*align-items:\s*center/,
    "legal note stacks below the copyright"
  );
});

test("the shared compact footer keeps links and copy centred on phones", () => {
  const footer = readProject("views/partials/footer.ejs");
  const navbar = readProject("public/css/navbar.css");

  assert.match(footer, /class="site-footer__links[^"]*justify-content-center/);
  assert.match(footer, /class="site-footer__copy[^"]*text-center/);
  assert.match(
    navbar,
    /@media \(max-width: 639\.98px\)[\s\S]*?\.site-footer \.site-footer__links\s*\{[^}]*justify-content:\s*center/
  );
});
