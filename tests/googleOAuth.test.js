/**
 * LocalPros · tests/googleOAuth.test.js
 * ---------------------------------------------------------------------------
 * The Google button must always take the user to Google's login screen, even
 * when they already have a Google session in the same browser.
 */
import "dotenv/config";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startApp, makeClient } from "./support.mjs";

const googleConfigured = Boolean(
  process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
);

let base;
let close;

before(async () => {
  ({ base, close } = await startApp());
});
after(async () => {
  await close();
});

test(
  "GET /auth/google redirects to Google with a forced login prompt",
  { skip: googleConfigured ? false : "Google OAuth credentials are not configured." },
  async () => {
    const cfetch = makeClient(base);
    const res = await cfetch("/auth/google");

    assert.equal(res.status, 302);
    const location = res.headers.get("location") || "";
    const url = new URL(location);

    assert.equal(url.origin, "https://accounts.google.com");
    assert.equal(url.searchParams.get("prompt"), "login", "forces the Google login screen");
    assert.equal(url.searchParams.get("client_id"), process.env.GOOGLE_CLIENT_ID);
    assert.equal(url.searchParams.get("response_type"), "code");
    assert.match(
      url.searchParams.get("redirect_uri") || "",
      /\/auth\/google\/callback$/,
      "callback URL is preserved"
    );
    assert.ok(url.searchParams.get("state"), "OAuth state is present");
  }
);
