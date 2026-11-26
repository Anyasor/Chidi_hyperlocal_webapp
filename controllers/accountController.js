/**
 * LocalPros · controllers/accountController.js
 * HTTP handlers for the customer account panel on the dashboard.
 *
 *   POST /account             — update name / email / phone
 *   POST /account/location    — switch the default service address
 *   POST /account/deactivate  — soft-delete the account + end the session
 *
 * CSRF is enforced globally (middleware/security.js). Validation is
 * server-side; outcomes are surfaced as a one-shot session flash.
 */
import { isValidEmail, normalizeEmail } from "../lib/email.js";
import {
  emailTaken,
  updateProfile,
  deactivateUser,
  setDefaultAddress,
} from "../services/accountService.js";

/** Where the account form lives; errors/success bounce back here. */
const ACCOUNT_REDIRECT = "/customer/dashboard#settings";

function setFlash(req, type, message) {
  if (req.session) req.session.flash = { type, message };
}

/**
 * Validate the account form. Returns { errors, values } where values are the
 * normalized strings that are safe to persist.
 */
export function validateProfile(body = {}) {
  const errors = {};

  const fullName = String(body.name || "").trim().replace(/\s+/g, " ");
  if (fullName.length < 2) errors.name = "Please enter your full name.";
  else if (fullName.length > 160) errors.name = "Name must be 160 characters or fewer.";

  const email = normalizeEmail(body.email);
  if (!email) errors.email = "Email is required.";
  else if (!isValidEmail(email)) errors.email = "Enter a valid email address.";

  const rawPhone = String(body.phone || "").trim();
  let phone = null;
  if (rawPhone) {
    const cleaned = rawPhone.replace(/[\s().-]/g, "");
    if (!/^\+?\d{7,15}$/.test(cleaned)) {
      errors.phone = "Enter a valid phone number.";
    } else {
      phone = cleaned;
    }
  }

  const parts = fullName.split(" ").filter(Boolean);
  const firstName = parts.shift() || "";
  const lastName = parts.join(" ");

  return { errors, values: { firstName, lastName, fullName, email, phone } };
}

/* -------------------------------------------------------------- POST /account */
export async function updateAccount(req, res, next) {
  const userId = req.user && req.user.id;
  if (!userId) return res.redirect("/login");

  const { errors, values } = validateProfile(req.body || {});
  const firstError = Object.values(errors)[0];
  if (firstError) {
    setFlash(req, "error", firstError);
    return res.redirect(ACCOUNT_REDIRECT);
  }

  try {
    const clash = await emailTaken(values.email, userId);
    if (clash) {
      setFlash(req, "error", "That email address is already in use.");
      return res.redirect(ACCOUNT_REDIRECT);
    }

    await updateProfile(userId, {
      firstName: values.firstName,
      lastName: values.lastName,
      email: values.email,
      phone: values.phone,
    });
    setFlash(req, "success", "Your account details were saved.");
    return res.redirect(ACCOUNT_REDIRECT);
  } catch (error) {
    return next(error);
  }
}

/* ----------------------------------------------------- POST /account/location */
export async function updateLocation(req, res, next) {
  const userId = req.user && req.user.id;
  if (!userId) return res.redirect("/login");

  const addressId = Number.parseInt(req.body && req.body.address_id, 10);
  if (!Number.isInteger(addressId)) {
    setFlash(req, "error", "Choose one of your saved addresses.");
    return res.redirect(ACCOUNT_REDIRECT);
  }

  try {
    const saved = await setDefaultAddress(userId, addressId);
    setFlash(
      req,
      saved ? "success" : "error",
      saved ? "Service location updated." : "That address could not be found."
    );
  } catch (error) {
    return next(error);
  }
  return res.redirect(ACCOUNT_REDIRECT);
}

/* --------------------------------------------------- POST /account/deactivate */
export async function deactivateAccount(req, res, next) {
  const userId = req.user && req.user.id;
  if (!userId) return res.redirect("/login");

  try {
    await deactivateUser(userId);
  } catch (error) {
    return next(error);
  }

  // End the session completely (soft delete only — the row is kept).
  req.logout(() => {
    req.session.destroy(() => {
      res.clearCookie("connect.sid");
      res.redirect("/login?deactivated=1");
    });
  });
}
