/**
 * LocalPros · controllers/messageController.js
 * HTTP handlers for the in-app messenger.
 *
 *   GET  /messages                  — conversation list / redirect to newest
 *   GET  /messages/:conversationId  — server-rendered thread
 *   POST /messages/:conversationId  — persist a message (JSON)
 *
 * Authorization is enforced here: a conversation is only visible to its
 * customer or provider. A non-participant (or a missing conversation) always
 * gets 404 so the endpoint never leaks whether a conversation exists.
 *
 * Message bodies are stored raw and escaped on output (EJS `<%= %>` on the
 * server, textContent/escaping on the client) — never stored pre-escaped.
 */
import pool from "../config/db.js";
import { formatSchedule } from "./bookingHelper.js";
import { publishMessage, publishRead } from "../lib/realtime.js";
import {
  getConversationForUser,
  listConversationsForUser,
  getMessages,
  addMessage,
  markRead,
  MAX_MESSAGE,
} from "../services/conversationService.js";

/** Parse a positive-integer route param; returns null when invalid. */
function parseConversationId(value) {
  if (value === undefined || value === null || value === "") return null;
  const id = Number.parseInt(value, 10);
  if (!Number.isInteger(id) || id < 1) return null;
  return id;
}

/* ------------------------------------------------------------------ limiting
   A small per-user fixed-window limiter. Chat sends are short and bursty, so
   this is intentionally generous; the global limiter still applies to abuse. */
const RATE_WINDOW_MS = 10_000;
const RATE_MAX = 20;
const sends = new Map(); // userId -> { count, resetAt }

function isRateLimited(userId) {
  const now = Date.now();
  const entry = sends.get(userId);
  if (!entry || now > entry.resetAt) {
    sends.set(userId, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return false;
  }
  entry.count += 1;
  return entry.count > RATE_MAX;
}

const PARTICIPANTS = (conversation) => [
  conversation.customer_id,
  conversation.provider_id,
];

/* -------------------------------------------------------------------------- */
/* GET /messages and GET /messages/:conversationId                            */
/* -------------------------------------------------------------------------- */
export async function renderMessagesPage(req, res, next) {
  const userId = req.user && req.user.id;
  if (!userId) return res.redirect("/login");

  const raw = req.params.conversationId;

  try {
    const conversations = await listConversationsForUser(userId);

    // /messages with an invalid id is treated as "not found".
    if (raw !== undefined && parseConversationId(raw) === null) {
      return res.status(404).render("error", { message: "Conversation not found." });
    }

    const conversationId = parseConversationId(raw);

    // /messages with no id → newest thread, or the empty list.
    if (conversationId === null) {
      if (conversations.length > 0) {
        return res.redirect(`/messages/${conversations[0].conversation_id}`);
      }
      return res.status(200).render("messages", {
        title: "Messages — LocalPros",
        metaDescription: "Your LocalPros booking conversations.",
        conversation: null,
        messages: [],
        otherParty: null,
        booking: null,
        conversations,
      });
    }

    const conversation = await getConversationForUser(conversationId, userId);
    if (!conversation) {
      return res.status(404).render("error", { message: "Conversation not found." });
    }

    // Mark the other party's messages as read on open, then tell them.
    await markRead(conversationId, userId);
    publishRead(conversationId, userId, PARTICIPANTS(conversation));

    const messages = await getMessages(conversationId);
    const otherPartyId =
      conversation.customer_id === userId ? conversation.provider_id : conversation.customer_id;

    const [otherPartyResult, bookingResult] = await Promise.all([
      pool.query(
        "SELECT id, first_name, last_name, role FROM users WHERE id = $1",
        [otherPartyId]
      ),
      pool.query(
        `SELECT id, title, status, address, scheduled_at
           FROM jobs WHERE id = $1`,
        [conversation.booking_id]
      ),
    ]);

    const otherParty = otherPartyResult.rows[0] || null;
    const booking = bookingResult.rows[0] || null;

    return res.status(200).render("messages", {
      title: "Messages — LocalPros",
      metaDescription: "Your LocalPros booking conversations.",
      conversation,
      messages,
      otherParty,
      booking: booking ? { ...booking, schedule: formatSchedule(booking.scheduled_at), jobNumber: booking.id } : null,
      conversations,
    });
  } catch (error) {
    next(error);
  }
}

/* -------------------------------------------------------------------------- */
/* POST /messages/:conversationId/read                                        */
/* -------------------------------------------------------------------------- */
/**
 * Mark a conversation read for the caller and tell both participants. The
 * reader's own room gets the event too, so their dashboard can clear the
 * unread badge; the other party can render a "Seen" receipt.
 */
export async function markConversationRead(req, res, next) {
  const userId = req.user && req.user.id;
  if (!userId) return res.status(401).json({ error: "Unauthorized" });

  const conversationId = parseConversationId(req.params.conversationId);
  if (conversationId === null) {
    return res.status(404).json({ error: "Conversation not found" });
  }

  try {
    const conversation = await getConversationForUser(conversationId, userId);
    if (!conversation) {
      return res.status(404).json({ error: "Conversation not found" });
    }

    const marked = await markRead(conversationId, userId);
    publishRead(conversationId, userId, PARTICIPANTS(conversation));
    return res.json({ ok: true, conversationId, marked });
  } catch (error) {
    return next(error);
  }
}

/* -------------------------------------------------------------------------- */
/* POST /messages/:conversationId                                             */
/* -------------------------------------------------------------------------- */
export async function postMessage(req, res, next) {
  const userId = req.user && req.user.id;
  if (!userId) return res.status(401).json({ error: "Unauthorized" });

  const conversationId = parseConversationId(req.params.conversationId);
  if (conversationId === null) {
    return res.status(404).json({ error: "Conversation not found" });
  }

  if (isRateLimited(userId)) {
    return res.status(429).json({ error: "Too many messages — please slow down." });
  }

  try {
    const conversation = await getConversationForUser(conversationId, userId);
    if (!conversation) {
      return res.status(404).json({ error: "Conversation not found" });
    }

    const trimmed = String((req.body && req.body.body) || "").trim();
    if (trimmed.length === 0) {
      return res.status(400).json({ error: "Message cannot be empty." });
    }
    if (trimmed.length > MAX_MESSAGE) {
      return res
        .status(400)
        .json({ error: `Message must be ${MAX_MESSAGE} characters or fewer.` });
    }

    const message = await addMessage(pool, conversationId, userId, trimmed);
    publishMessage(message, PARTICIPANTS(conversation));

    return res.status(201).json({
      message: {
        id: message.id,
        conversation_id: message.conversation_id,
        sender_id: message.sender_id,
        body: message.body,
        created_at: message.created_at,
        read_at: message.read_at,
      },
    });
  } catch (error) {
    return next(error);
  }
}
