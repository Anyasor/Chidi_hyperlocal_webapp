/**
 * LocalPros · tests/homepageMenu.test.js
 * ---------------------------------------------------------------------------
 * Static guards for the shared homepage/marketing mobile drawer:
 *   * the header sits above the backdrop so the hamburger remains tappable
 *   * the drawer sits above both of them
 *   * nav.js actually binds the toggle and backdrop interactions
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

test("the mobile drawer layers keep the hamburger clickable", () => {
  const css = readProject("public/css/navbar.css");
  const backdropZ = declaredZIndex(css, ".nav-backdrop {");
  const headerZ = declaredZIndex(css, ".site-header {");
  const drawerZ = declaredZIndex(css, ".nav-links {");

  assert.ok(headerZ > backdropZ, `header ${headerZ} must beat backdrop ${backdropZ}`);
  assert.ok(drawerZ > headerZ, `drawer ${drawerZ} must beat header ${headerZ}`);
});

test("nav.js toggles the drawer from the hamburger and backdrop", () => {
  const js = readProject("public/js/nav.js");

  assert.match(js, /toggle\.addEventListener\("click"/);
  assert.match(js, /backdrop\.addEventListener\("click"/);
  assert.match(js, /links\.classList\.toggle\("is-open", open\)/);
});
