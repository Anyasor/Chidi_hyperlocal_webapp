/**
 * LocalPros · tests/mobileDashboardMenu.test.js
 * ---------------------------------------------------------------------------
 * Static guards for the mobile dashboard offcanvas:
 *   * the drawer must paint above its backdrop, or menu taps close it
 *   * the sidebar toggle is revealed below 992px
 *   * the external PeerJS CDN script cannot delay the local scripts that own
 *     the hamburger / sidebar behaviour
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

function declaredZIndex(css, selector) {
  const start = css.indexOf(selector);
  assert.notEqual(start, -1, `${selector} should exist`);
  const block = css.slice(start, css.indexOf("}", start));
  const match = block.match(/z-index:\s*(\d+)/);
  assert.ok(match, `${selector} should declare a z-index`);
  return Number(match[1]);
}

test("the mobile sidebar drawer sits above its backdrop", () => {
  const css = readProject("public/css/dashboard.css");

  assert.match(
    css,
    /@media \(max-width: 991\.98px\)\s*\{\s*\.sidebar-toggle\s*\{[^}]*display:\s*grid/,
    "the offcanvas toggle is shown on phones"
  );

  const drawerZ = declaredZIndex(css, ".sidebar {");
  const backdropZ = declaredZIndex(css, ".sidebar-backdrop {");
  assert.ok(
    drawerZ > backdropZ,
    `drawer z-index ${drawerZ} must beat backdrop z-index ${backdropZ}`
  );
});

test("PeerJS loads after the page scripts so mobile menus initialize promptly", () => {
  const footer = readProject("views/partials/footer.ejs");
  const pageScripts = footer.indexOf("pageScripts.forEach");
  const peerScript = footer.indexOf("peerjs@1.5.5");

  assert.notEqual(pageScripts, -1, "page scripts are rendered");
  assert.notEqual(peerScript, -1, "PeerJS is rendered");
  assert.ok(
    peerScript > pageScripts,
    "a slow CDN must not block core.js / nav.js / dashboard.js"
  );
});
