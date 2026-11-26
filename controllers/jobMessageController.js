/**
 * LocalPros · controllers/jobMessageController.js
 * ---------------------------------------------------------------------------
 * HTTP handlers for the WhatsApp-themed dashboard chat widget.
 *
 *   GET  /api/messages/:jobId — thread for the job's customer or provider
 *   POST /api/messages/:jobId — persist + broadcast one message
 *
 * Non-participants get 404 (never 403) so the API cannot reveal whether a job
 * or conversation exists. CSRF is enforced globally by doubleCsrfProtection.
 */
import {
  getJobThreadForUser,
  postJobMessageForUser,
} from "../services/jobMessageService.js";
import { markRead } from "../services/conversationService.js";
import { publishMessage, publishRead } from "../lib/realtime.js";
import { toWhatsAppUrl } from "../lib/phone.js";

function parseJobId(raw) {
  const id = Number.parseInt(raw, 10);
  return Number.isInteger(id) && id > 0 ? id : null;
}

const messageDto = (message) => ({
  id: message.id,
  senderId: message.sender_id,
  body: message.body,
  createdAt: message.created_at,
});

function peerDto(peer) {
  if (!peer) return null;
  return {
    id: peer.id,
    name: `${peer.first_name || ""} ${peer.last_name || ""}`.trim() || "LocalPros member",
    phone: peer.phone || null,
    waUrl: toWhatsAppUrl(peer.phone),
  };
}

/** GET /api/messages/:jobId */
export async function getJobMessages(req, res) {
  const userId = req.user && req.user.id;
  if (!userId) return res.status(401).json({ error: "Unauthorized" });

  const jobId = parseJobId(req.params.jobId);
  if (!jobId) return res.status(400).json({ error: "Invalid job id" });

  try {
    const thread = await getJobThreadForUser(jobId, userId);
    if (!thread) return res.status(404).json({ error: "Conversation not found" });

    if (thread.conversation) {
      const changed = await markRead(thread.conversation.id, userId);
      if (changed > 0) {
        publishRead(thread.conversation.id, userId, [
          thread.job.customer_id,
          thread.job.provider_id,
        ]);
      }
    }

    return res.status(200).json({
      jobId,
      job: thread.job
        ? { id: thread.job.id, title: thread.job.title, status: thread.job.status }
        : null,
      conversationId: thread.conversation ? thread.conversation.id : null,
      currentUserId: Number(userId),
      peer: peerDto(thread.peer),
      messages: thread.messages.map(messageDto),
    });
  } catch (error) {
    console.error("[GET /api/messages/:jobId] error:", error.message);
    return res.status(500).json({ error: "Could not load messages." });
  }
}

/** POST /api/messages/:jobId */
export async function postJobMessage(req, res) {
  const userId = req.user && req.user.id;
  if (!userId) return res.status(401).json({ error: "Unauthorized" });

  const jobId = parseJobId(req.params.jobId);
  if (!jobId) return res.status(400).json({ error: "Invalid job id" });

  try {
    const result = await postJobMessageForUser(jobId, userId, req.body && req.body.body);
    if (result.status === 404) {
      return res.status(404).json({ error: "Conversation not found" });
    }
    if (result.status === 409) {
      return res.status(409).json({ error: "A specialist must be assigned before chatting." });
    }

    publishMessage(result.message, result.participants);
    return res.status(201).json({
      jobId,
      conversationId: result.conversation.id,
      message: messageDto(result.message),
    });
  } catch (error) {
    if (error && error.status === 400) {
      return res.status(400).json({ error: error.message });
    }
    console.error("[POST /api/messages/:jobId] error:", error.message);
    return res.status(500).json({ error: "Could not send message." });
  }
}
