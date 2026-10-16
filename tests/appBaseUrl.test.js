/**
 * LocalPros · tests/appBaseUrl.test.js
 * The production boot guard for APP_BASE_URL. Runs in a child process because
 * it calls process.exit(1) at import time.
 *
 * The guard sits BEFORE the session store is created, so a misconfigured
 * production boot exits without ever connecting to the database. We still pin
 * DB_NAME to the test database so nothing can touch the developer database.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverPath = path.resolve(__dirname, "..", "server.js");

const VALID_SECRET = "test-session-secret-0123456789-abcdef";

/** Spawn `node server.js` in production with a controlled environment. */
function spawnProdServer(env) {
  return spawn(process.execPath, [serverPath], {
    cwd: path.resolve(__dirname, ".."),
    env: {
      ...process.env,
      NODE_ENV: "production",
      SESSION_SECRET: VALID_SECRET,
      DEMO_MODE: "",
      // Never let a child reach the developer database.
      DB_NAME: "localpros_test",
      ...env,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function waitForExit(child) {
  return new Promise((resolve) => {
    let stderr = "";
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("exit", (code) => resolve({ code, stderr }));
  });
}

test("a missing APP_BASE_URL exits with code 1 in production", async () => {
  const child = spawnProdServer({ APP_BASE_URL: "" });
  const { code, stderr } = await waitForExit(child);

  assert.equal(code, 1);
  assert.match(stderr, /APP_BASE_URL/);
});

test("a non-https APP_BASE_URL exits with code 1 in production", async () => {
  const child = spawnProdServer({ APP_BASE_URL: "http://insecure.example" });
  const { code, stderr } = await waitForExit(child);

  assert.equal(code, 1);
  assert.match(stderr, /APP_BASE_URL/);
  assert.match(stderr, /https/i);
});
