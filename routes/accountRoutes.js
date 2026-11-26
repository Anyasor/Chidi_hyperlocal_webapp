/**
 * LocalPros · routes/accountRoutes.js
 * Customer account mutations (profile, location, deactivation).
 *
 * CSRF protection is applied globally in server.js (doubleCsrfProtection runs
 * before these routes are mounted), so every POST here needs a valid token.
 */
import express from "express";
import { requireAuth } from "../middleware/auth.js";
import {
  updateAccount,
  updateLocation,
  deactivateAccount,
} from "../controllers/accountController.js";

const router = express.Router();

router.post("/account", requireAuth, updateAccount);
router.post("/account/location", requireAuth, updateLocation);
router.post("/account/deactivate", requireAuth, deactivateAccount);

export default router;
