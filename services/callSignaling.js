/**
 * LocalPros · services/callSignaling.js
 * ---------------------------------------------------------------------------
 * Socket.IO signaling for PeerJS voice/video calls.
 *
 * All identities come from the authenticated session (socket.request.user).
 * Client payloads only identify the booking, the other participant and the
 * PeerJS id — every one of those is re-checked in PostgreSQL before an event
 * is forwarded to another user's room.
 */
import {
  getCallableBooking,
  getCallerName,
  getLatestCallBetween,
  getRingingCall,
  logCallEvent,
  normalizeCallType,
} from "./callService.js";
import { callUserRoom } from "../lib/realtime.js";

const positiveId = (value) => {
  const id = Number.parseInt(value, 10);
  return Number.isInteger(id) && id > 0 ? id : null;
};

const ackWith = (ack, payload) => {
  if (typeof ack === "function") ack(payload);
};

const fail = (socket, ack, message) => {
  socket.emit("call:error", { error: message });
  ackWith(ack, { ok: false, error: message });
};

/** Register all call events on one authenticated socket. */
export function registerCallSignaling(socket, io) {
  const userId = socket.request.user && socket.request.user.id;
  if (!userId) return;

  /** call:initiate → call:incoming (or call:unavailable when offline). */
  socket.on("call:initiate", async (payload = {}, ack) => {
    const bookingId = positiveId(payload.bookingId);
    const targetUserId = positiveId(payload.targetUserId);
    const callType = normalizeCallType(payload.callType);

    if (
      !bookingId ||
      !targetUserId ||
      targetUserId === userId ||
      !callType
    ) {
      return fail(socket, ack, "Invalid call request.");
    }

    try {
      const booking = await getCallableBooking(bookingId, userId, targetUserId);
      if (!booking) return fail(socket, ack, "This booking is not available for calls.");

      const callerName = await getCallerName(userId);
      const initiated = await logCallEvent({
        bookingId,
        callerId: userId,
        receiverId: targetUserId,
        callType,
        status: "initiated",
      });

      const room = io.sockets.adapter.rooms.get(callUserRoom(targetUserId));
      if (!room || room.size === 0) {
        await logCallEvent({
          bookingId,
          callerId: userId,
          receiverId: targetUserId,
          callType,
          status: "missed",
          ended: true,
        });
        socket.emit("call:unavailable", { bookingId, callId: initiated.id });
        return ackWith(ack, { ok: false, unavailable: true, error: "The other person is offline." });
      }

      io.to(callUserRoom(targetUserId)).emit("call:incoming", {
        bookingId,
        callId: initiated.id,
        callerUserId: userId,
        callerName,
        callType,
      });
      return ackWith(ack, { ok: true, callId: initiated.id });
    } catch (error) {
      console.error("[socket] call:initiate failed:", error.message);
      return fail(socket, ack, "Could not start the call. Please try again.");
    }
  });

  /** call:accept → call:accepted to the original caller. */
  socket.on("call:accept", async (payload = {}, ack) => {
    const bookingId = positiveId(payload.bookingId);
    const callerUserId = positiveId(payload.callerUserId);
    const receiverPeerId = String(payload.receiverPeerId || "").trim();

    if (!bookingId || !callerUserId || callerUserId === userId || !receiverPeerId) {
      return fail(socket, ack, "Invalid call acceptance.");
    }

    try {
      const booking = await getCallableBooking(bookingId, userId, callerUserId);
      if (!booking) return fail(socket, ack, "This call is no longer available.");

      const ringing = await getRingingCall(bookingId, callerUserId, userId);
      if (!ringing) return fail(socket, ack, "That call is no longer ringing.");

      await logCallEvent({
        bookingId,
        callerId: callerUserId,
        receiverId: userId,
        callType: normalizeCallType(ringing.call_type) || "voice",
        status: "accepted",
      });

      io.to(callUserRoom(callerUserId)).emit("call:accepted", {
        bookingId,
        receiverPeerId,
      });
      return ackWith(ack, { ok: true });
    } catch (error) {
      console.error("[socket] call:accept failed:", error.message);
      return fail(socket, ack, "Could not accept the call.");
    }
  });

  /** call:decline → call:declined to the original caller. */
  socket.on("call:decline", async (payload = {}, ack) => {
    const bookingId = positiveId(payload.bookingId);
    const callerUserId = positiveId(payload.callerUserId);

    if (!bookingId || !callerUserId || callerUserId === userId) {
      return fail(socket, ack, "Invalid call decline.");
    }

    try {
      const booking = await getCallableBooking(bookingId, userId, callerUserId);
      if (!booking) return fail(socket, ack, "This call is no longer available.");

      const ringing = await getRingingCall(bookingId, callerUserId, userId);
      await logCallEvent({
        bookingId,
        callerId: callerUserId,
        receiverId: userId,
        callType: normalizeCallType(ringing && ringing.call_type) || "voice",
        status: "declined",
        ended: true,
      });

      io.to(callUserRoom(callerUserId)).emit("call:declined", { bookingId });
      return ackWith(ack, { ok: true });
    } catch (error) {
      console.error("[socket] call:decline failed:", error.message);
      return fail(socket, ack, "Could not decline the call.");
    }
  });

  /** call:end → call:ended to the other participant. */
  socket.on("call:end", async (payload = {}, ack) => {
    const bookingId = positiveId(payload.bookingId);
    const targetUserId = positiveId(payload.targetUserId);

    if (!bookingId || !targetUserId || targetUserId === userId) {
      return fail(socket, ack, "Invalid call end.");
    }

    try {
      const booking = await getCallableBooking(bookingId, userId, targetUserId);
      if (!booking) return fail(socket, ack, "This booking is no longer available.");

      const latest = await getLatestCallBetween(bookingId, userId, targetUserId);
      if (latest) {
        await logCallEvent({
          bookingId,
          callerId: latest.caller_id,
          receiverId: latest.receiver_id,
          callType: normalizeCallType(latest.call_type) || "voice",
          status: "completed",
          ended: true,
        });
      }

      io.to(callUserRoom(targetUserId)).emit("call:ended", { bookingId });
      return ackWith(ack, { ok: true });
    } catch (error) {
      console.error("[socket] call:end failed:", error.message);
      return fail(socket, ack, "Could not end the call.");
    }
  });
}
