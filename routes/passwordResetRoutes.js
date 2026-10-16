/**
 * LocalPros · routes/passwordResetRoutes.js
 * Forgot/reset password pages and their submissions.
 *
 * CSRF is enforced globally (middleware/security.js → doubleCsrfProtection),
 * so every POST here requires a valid token via the x-csrf-token header or the
 * _csrf form field. Rate limits are applied per route below.
 */
import express from "express";
import {
  getForgotPassword,
  getResetPassword,
  postForgotPassword,
  postResetPassword,
} from "../controllers/passwordResetController.js";
import {
  forgotPasswordEmailLimiter,
  forgotPasswordIpLimiter,
  resetPasswordIpLimiter,
} from "../middleware/security.js";

const router = express.Router();

router.get("/forgot-password", getForgotPassword);
router.post(
  "/forgot-password",
  forgotPasswordIpLimiter,
  forgotPasswordEmailLimiter,
  postForgotPassword
);

router.get("/reset-password", getResetPassword);
router.post("/reset-password", resetPasswordIpLimiter, postResetPassword);

export default router;
