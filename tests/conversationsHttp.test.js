/**
 * LocalPros · tests/conversationsHttp.test.js
 * ---------------------------------------------------------------------------
 * HTTP/rendering safety for the messaging slice (no database required):
 *   * unauthenticated access to /messages is rejected
 *   * message bodies are HTML-escaped in the rendered thread (stored raw,
 *     escaped on output)
 *   * the server-rendered chat context script is valid JSON
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ejs from "ejs";
import { startApp, makeClient } from "./support.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const MESSAGES_VIEW = path.join(here, "..", "views", "messages.ejs");

/* --------------------------------------------------------------- HTTP auth */

let base;
let close;

before(async () => {
  ({ base, close } = await startApp());
});
after(async () => {
  await close();
});

test("GET /messages without a session is not served as HTML", async () => {
  const cfetch = makeClient(base);
  const res = await cfetch("/messages");
  assert.notEqual(res.status, 200, "anonymous visitors must not see the inbox");
  assert.ok([301, 302, 303, 401].includes(res.status), `unexpected status ${res.status}`);
});

test("POST /messages/:id without a session is rejected", async () => {
  const cfetch = makeClient(base);
  const res = await cfetch("/messages/1", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ body: "hi" }),
  });
  assert.notEqual(res.status, 200);
  assert.notEqual(res.status, 201);
});

/* --------------------------------------------------------- output escaping */

async function renderThread(body) {
  return ejs.renderFile(MESSAGES_VIEW, {
    title: "Messages — LocalPros",
    metaDescription: "test",
    csrfToken: "test-token",
    demoMode: false,
    user: { id: 1, firstName: "Ada", fullName: "Ada Obi", role: "customer" },
    conversation: { id: 42, booking_id: 7, customer_id: 1, provider_id: 2 },
    otherParty: { id: 2, first_name: "Yusuf", last_name: "Musa", role: "provider" },
    booking: { id: 7, title: "Leak repair", status: "accepted", schedule: "Today" },
    conversations: [],
    messages: [
      {
        id: 100,
        conversation_id: 42,
        sender_id: 2,
        body,
        created_at: new Date("2026-10-15T10:00:00Z"),
        read_at: null,
      },
    ],
  });
}

test("message HTML is escaped, never injected", async () => {
  const payload = '<script>alert("xss")</script><img src=x onerror=alert(1)>';
  const html = await renderThread(payload);

  assert.ok(!html.includes("<script>alert"), "script tag must not survive");
  assert.ok(!html.includes("onerror=alert(1)>"), "attribute injection must not survive");
  assert.ok(html.includes("&lt;script&gt;"), "escaped script tag should be present");
});

test("the chat context script is valid, parseable JSON", async () => {
  const html = await renderThread("hello");
  const match = html.match(
    /<script type="application\/json" id="chat-data">([\s\S]*?)<\/script>/
  );
  assert.ok(match, "chat-data script tag is rendered");
  const parsed = JSON.parse(match[1]);
  assert.equal(parsed.conversationId, 42);
  assert.equal(parsed.userId, 1);
  assert.equal(parsed.otherPartyId, 2);
});
