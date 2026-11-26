/**
 * LocalPros · routes/messageRoutes.js
 * Database-backed in-app messaging.
 *
 *   GET  /messages                    — list (or redirect to the most recent)
 *   GET  /messages/:conversationId    — server-rendered thread
 *   POST /messages/:conversationId    — persist a message (JSON)
 *
 * All routes require a signed-in session; membership is enforced in the
 * controller (a non-participant always gets 404, never 403, so the existence
 * of a conversation is never leaked).
 */
import express from "express";
import { requireAuth } from "../middleware/auth.js";
import {
  renderMessagesPage,
  postMessage,
  markConversationRead,
} from "../controllers/messageController.js";

const router = express.Router();

router.get("/", requireAuth, renderMessagesPage);
router.get("/:conversationId", requireAuth, renderMessagesPage);
router.post("/:conversationId/read", requireAuth, markConversationRead);
router.post("/:conversationId", requireAuth, postMessage);

export default router;
