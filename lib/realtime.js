/**
 * LocalPros · lib/realtime.js
 * ---------------------------------------------------------------------------
 * Small indirection so HTTP controllers can publish Socket.IO events without
 * importing server.js (which would create an import cycle).
 *
 * server.js calls setRealtime(io) once; controllers call publishMessage() /
 * publishRead(). All payloads are deliberately limited to the fields the UI
 * needs — never the whole row.
 */

let ioRef = null;

/** Remember the Socket.IO server instance. */
export function setRealtime(server) {
  ioRef = server;
}

/** The Socket.IO server, or null when realtime is not mounted (e.g. tests). */
export function getRealtime() {
  return ioRef;
}

/** Room name for a conversation; membership is verified before joining. */
export function conversationRoom(conversationId) {
  return `conv:${conversationId}`;
}

/** Per-user room used for dashboard badge/preview updates. */
export function userRoom(userId) {
  return `user:${userId}`;
}

/**
 * Per-user room used by call signaling. Kept separate from `userRoom()` so
 * existing message/job events are unaffected while calls use the documented
 * `user_${userId}` room name.
 */
export function callUserRoom(userId) {
  return `user_${userId}`;
}

/** Room every connected provider joins, so a claimed job can be retracted. */
export const PROVIDERS_ROOM = "providers";

/** Sanitized, client-safe message payload. */
export function messagePayload(message) {
  return {
    id: message.id,
    conversationId: message.conversation_id,
    senderId: message.sender_id,
    body: message.body,
    createdAt: message.created_at,
  };
}

/**
 * Broadcast a newly persisted message to the conversation room and to each
 * participant's personal room (so dashboards can refresh previews/badges).
 * Persist first, emit second — always.
 */
export function publishMessage(message, participantIds = []) {
  if (!ioRef || !message) return;
  const payload = messagePayload(message);
  ioRef.to(conversationRoom(payload.conversationId)).emit("message:new", payload);
  for (const userId of participantIds) {
    ioRef.to(userRoom(userId)).emit("conversation:updated", payload);
  }
}

/**
 * Broadcast that `readerId` has read a conversation to every participant —
 * including the reader — so dashboards can clear their own unread badge and the
 * other party can show a read receipt.
 */
export function publishRead(conversationId, readerId, participantIds = []) {
  if (!ioRef) return;
  const payload = { conversationId: Number(conversationId), readerId: Number(readerId) };
  for (const userId of participantIds) {
    if (userId == null) continue;
    ioRef.to(userRoom(userId)).emit("conversation:read", payload);
  }
}

/**
 * Push a job status/milestone change to each participant's personal room. The
 * payload is id + status only — never the address, which the client already has
 * (or, for the customer, already owns).
 */
export function publishJobUpdate(participantIds = [], payload = {}) {
  if (!ioRef || !payload || payload.jobId == null) return;
  for (const userId of participantIds) {
    if (userId == null) continue;
    ioRef.to(userRoom(userId)).emit("job:updated", payload);
  }
}

/** Tell every connected provider to drop a lead card by id (it was just taken). */
export function publishJobTaken(jobId, exceptUserId = null) {
  if (!ioRef || jobId == null) return;
  let target = ioRef.to(PROVIDERS_ROOM);
  if (exceptUserId != null && typeof target.except === "function") {
    target = target.except(userRoom(exceptUserId));
  }
  target.emit("job:taken", { jobId: Number(jobId) });
}

/** Push a freshly posted job to one eligible provider's room as card HTML. */
export function publishJobNew(providerId, payload = {}) {
  if (!ioRef || providerId == null || payload.jobId == null) return;
  ioRef.to(userRoom(providerId)).emit("job:new", payload);
}
