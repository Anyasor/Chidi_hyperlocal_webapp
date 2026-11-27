/** LocalPros · tests/renderBootstrap.test.js — fresh-deploy bootstrap guard. */
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");

test("Render deploy seeds booking categories before starting the server", async () => {
  const pkg = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
  const render = await readFile(path.join(root, "render.yaml"), "utf8");
  const seed = await readFile(
    path.join(root, "scripts", "seed-categories.mjs"),
    "utf8"
  );

  assert.match(pkg.scripts["seed:categories"], /seed-categories\.mjs/);
  assert.match(
    render,
    /npm run db:bootstrap && npm run migrate:up && npm run seed:categories && npm start/
  );
  assert.match(seed, /service_categories/);
  assert.match(seed, /ON CONFLICT DO NOTHING/, "seed is idempotent");
  assert.ok(!/INSERT INTO users/.test(seed), "no demo users are seeded");
  assert.ok(!/INSERT INTO jobs/.test(seed), "no sample jobs are seeded");
});
