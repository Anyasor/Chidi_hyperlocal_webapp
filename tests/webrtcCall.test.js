/**
 * LocalPros · tests/webrtcCall.test.js
 * ---------------------------------------------------------------------------
 * Focused, DB-free checks for the voice/video call feature:
 *   * ICE server builder (STUN default, TURN from env only)
 *   * call authorization query shape + call-type validation
 *   * invalid signaling payloads are rejected before any DB lookup
 *   * dashboards mount the reusable modal and render call buttons
 *   * /api/webrtc-config is auth-only and CSP permits WebRTC origins
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildIceServers } from "../lib/webrtcConfig.js";
import { callUserRoom } from "../lib/realtime.js";
import {
  CALLABLE_STATUSES,
  getCallableBooking,
  normalizeCallType,
} from "../services/callService.js";
import { registerCallSignaling } from "../services/callSignaling.js";
import { startApp, makeClient } from "./support.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, "..");
const readProject = (relative) =>
  fs.readFileSync(path.join(projectRoot, relative), "utf8");

let base;
let close;

before(async () => {
  ({ base, close } = await startApp());
});

after(async () => {
  await close();
});

test("ICE servers use STUN and only include TURN when configured", () => {
  assert.deepEqual(
    buildIceServers({ STUN_URL: "stun:stun.example:3478" }),
    [{ urls: "stun:stun.example:3478" }]
  );

  assert.deepEqual(
    buildIceServers({
      STUN_URL: "stun:stun.example:3478",
      TURN_URL: "turn:turn.example:3478?transport=udp",
      TURN_USERNAME: "user",
      TURN_CREDENTIAL: "secret",
    }),
    [
      { urls: "stun:stun.example:3478" },
      {
        urls: "turn:turn.example:3478?transport=udp",
        username: "user",
        credential: "secret",
      },
    ]
  );
});

test("call signaling uses the documented user_<id> room", () => {
  assert.equal(callUserRoom(42), "user_42");
});

test("call types are limited to voice and video", () => {
  assert.equal(normalizeCallType("voice"), "voice");
  assert.equal(normalizeCallType("VIDEO"), "video");
  assert.equal(normalizeCallType("screen"), null);
});

test("call booking query requires both participants and an active status", async () => {
  let captured = null;
  const fakeClient = {
    query: async (sql, params) => {
      captured = { sql, params };
      return { rows: [{ id: 51, status: "accepted", customer_id: 7, provider_id: 3 }] };
    },
  };

  const row = await getCallableBooking(51, 7, 3, fakeClient);
  assert.equal(row.id, 51);
  assert.match(captured.sql, /j\.status::text = ANY\(\$2::text\[\]\)/);
  assert.match(captured.sql, /j\.customer_id = \$3 AND j\.provider_id = \$4/);
  assert.deepEqual(captured.params[1], CALLABLE_STATUSES);
  assert.deepEqual(captured.params.slice(2), [7, 3]);
});

test("invalid call:initiate payload is rejected without touching the DB", async () => {
  const emitted = [];
  const acks = [];
  const handlers = {};
  const socket = {
    request: { user: { id: 7 } },
    on: (event, handler) => {
      handlers[event] = handler;
    },
    emit: (event, payload) => emitted.push({ event, payload }),
  };
  const io = {
    sockets: { adapter: { rooms: { get: () => null } } },
    to: () => ({ emit: () => {} }),
  };

  registerCallSignaling(socket, io);
  assert.ok(handlers["call:initiate"], "initiate handler registered");

  await handlers["call:initiate"](
    { bookingId: 0, targetUserId: 3, callType: "voice" },
    (response) => acks.push(response)
  );

  assert.equal(emitted.length, 1);
  assert.equal(emitted[0].event, "call:error");
  assert.equal(acks.length, 1);
  assert.equal(acks[0].ok, false);
});

test("call_logs migration records every required state", () => {
  const sql = readProject("migrations/1793400000000_call-logs.sql");
  for (const column of [
    "booking_id",
    "caller_id",
    "receiver_id",
    "call_type",
    "status",
    "started_at",
    "ended_at",
  ]) {
    assert.match(sql, new RegExp(column), `missing column ${column}`);
  }
  for (const status of [
    "initiated",
    "accepted",
    "declined",
    "missed",
    "completed",
  ]) {
    assert.match(sql, new RegExp(`'${status}'`), `missing status ${status}`);
  }
});

test("both dashboards mount the call modal and expose call buttons", () => {
  for (const view of [
    "views/customer-dashboard.ejs",
    "views/provider-dashboard.ejs",
  ]) {
    const source = readProject(view);
    assert.match(source, /include\('partials\/call-modal'\)/);
    assert.match(source, /data-call-button/);
    assert.match(source, /data-call-type="voice"/);
    assert.match(source, /data-call-type="video"/);
  }

  const modal = readProject("views/partials/call-modal.ejs");
  assert.match(modal, /data-call-cancel/);
  assert.match(modal, /data-call-accept/);
  assert.match(modal, /data-call-decline/);
  assert.match(modal, /data-call-hangup/);
  assert.match(modal, /data-toggle-mute/);
  assert.match(modal, /data-toggle-camera/);
  assert.doesNotMatch(modal, /<script/i, "no inline scripts");
});

test("PeerJS v1.5.5 is loaded from the CSP-allowed CDN", () => {
  const footer = readProject("views/partials/footer.ejs");
  assert.match(
    footer,
    /https:\/\/unpkg\.com\/peerjs@1\.5\.5\/dist\/peerjs\.min\.js/
  );
});

test("GET /api/webrtc-config without a session is a JSON 401", async () => {
  const cfetch = makeClient(base);
  const res = await cfetch("/api/webrtc-config");
  assert.equal(res.status, 401);
  assert.match((await res.json()).error, /unauthorized/i);
});

test("CSP allows Socket.io, PeerJS signaling and WebRTC media", async () => {
  const cfetch = makeClient(base);
  const res = await cfetch("/");
  const csp = res.headers.get("content-security-policy") || "";
  assert.match(csp, /https:\/\/unpkg\.com/);
  assert.match(csp, /wss:/);
  assert.match(csp, /0\.peerjs\.com/);
  assert.match(csp, /blob:/);
  await res.arrayBuffer();
});
