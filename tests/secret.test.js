/**
 * SESSION_SECRET boot guard. The check runs at import time and calls
 * process.exit(1), so it must be exercised in a child process — importing the
 * server here would kill the test runner itself.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverPath = path.resolve(__dirname, "..", "server.js");

/** Spawn `node server.js` with a controlled environment. */
function spawnServer(env) {
  return spawn(process.execPath, [serverPath], {
    cwd: path.resolve(__dirname, ".."),
    // NODE_ENV=test keeps the in-memory session store, so no DB is touched.
    env: { ...process.env, NODE_ENV: "test", DEMO_MODE: "", ...env },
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

test("a SESSION_SECRET shorter than 32 characters exits with code 1", async () => {
  const child = spawnServer({ SESSION_SECRET: "too-short" });
  const { code, stderr } = await waitForExit(child);

  assert.equal(code, 1);
  assert.match(stderr, /SESSION_SECRET/);
});

test("a valid SESSION_SECRET lets the server reach the listening state", async () => {
  const child = spawnServer({
    SESSION_SECRET: "test-session-secret-0123456789-abcdef",
    PORT: "0",
  });

  let stdout = "";
  try {
    const started = await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`server did not start in time; stdout=${stdout}`)),
        10000
      );
      child.stdout.on("data", (chunk) => {
        stdout += chunk;
        if (stdout.includes("LocalPros running")) {
          clearTimeout(timer);
          resolve(true);
        }
      });
      child.on("exit", () => {
        clearTimeout(timer);
        reject(new Error(`server exited before listening; stdout=${stdout}`));
      });
    });
    assert.equal(started, true);
  } finally {
    child.kill();
  }
});
