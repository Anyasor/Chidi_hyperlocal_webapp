/**
 * LocalPros · routes/providerRoutes.js
 * Provider-only actions behind `/provider`.
 *
 *   POST /provider/jobs/:id/accept    — claim a pending job (atomic)
 *   POST /provider/jobs/:id/decline   — hide a lead (this provider only)
 *   POST /provider/jobs/:id/status    — advance status / post a milestone
 *   POST /provider/jobs/:id/delete    — hide one of this provider's jobs
 *   POST /provider/service-area       — save location, radius, categories
 *
 * Every route requires a signed-in user whose role is `provider`
 * (requireRole enforces both auth and role). CSRF is enforced globally.
 */
import express from "express";
import { requireRole } from "../middleware/auth.js";
import {
  acceptJob,
  declineLead,
  updateJobStatus,
  deleteJobForProvider,
  updateServiceArea,
} from "../controllers/providerController.js";

const router = express.Router();
const providerOnly = requireRole("provider");

router.post("/jobs/:id/accept", providerOnly, acceptJob);
router.post("/jobs/:id/decline", providerOnly, declineLead);
router.post("/jobs/:id/status", providerOnly, updateJobStatus);
router.post("/jobs/:id/delete", providerOnly, deleteJobForProvider);
router.post("/service-area", providerOnly, updateServiceArea);

export default router;
