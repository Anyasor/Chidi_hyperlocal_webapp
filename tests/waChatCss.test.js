/** LocalPros · tests/waChatCss.test.js — exact WhatsApp palette hooks. */
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const CSS = path.join(here, "..", "public", "css", "wa-chat.css");

test("the split-screen stylesheet uses the requested WhatsApp colors", async () => {
  const css = await readFile(CSS, "utf8");

  assert.ok(css.includes("#075E54"), "header green");
  assert.ok(css.includes("#ECE5DD"), "chat background");
  assert.ok(css.includes("#DCF8C6"), "sent bubble");
  assert.ok(css.includes("#FFFFFF"), "received bubble");
  assert.ok(css.includes("grid-template-columns"), "split-screen layout");
});
