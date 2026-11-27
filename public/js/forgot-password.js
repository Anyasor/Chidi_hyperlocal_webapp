/**
 * LocalPros · forgot-password.js
 * Progressive enhancement for views/forgot-password.ejs:
 *   inline email validation · loading state · in-page confirmation ·
 *   server/API error banner (typed email is preserved).
 *
 * Without JavaScript the form posts natively and the server renders the
 * confirmation state at /forgot-password?sent=1.
 */
(function () {
  "use strict";

  const form = document.getElementById("fp-form");
  if (!form) return;

  const email = document.getElementById("fp-email");
  const fieldError = document.getElementById("fp-email-error");
  const alertBox = document.getElementById("fp-alert");
  const alertText = document.getElementById("fp-alert-text");
  const submit = document.getElementById("fp-submit");
  const spinner = document.getElementById("fp-spinner");
  const buttonLabel = submit && submit.querySelector(".fp-btn__label");
  const status = document.getElementById("fp-status");
  const success = document.getElementById("fp-success");
  const lede = document.getElementById("fp-lede");
  const alt = document.getElementById("fp-alt");
  const returnLink = document.getElementById("fp-return");

  if (!email || !submit || !buttonLabel || !success) return;

  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const originalLabel = buttonLabel.textContent;
  let busy = false;

  function csrfToken() {
    const meta = document.querySelector('meta[name="csrf-token"]');
    return meta ? meta.getAttribute("content") || "" : "";
  }

  function setFieldError(message) {
    if (!fieldError) return;
    if (!message) {
      fieldError.textContent = "";
      fieldError.hidden = true;
      email.removeAttribute("aria-invalid");
      email.classList.remove("is-invalid");
      return;
    }
    fieldError.textContent = message;
    fieldError.hidden = false;
    email.setAttribute("aria-invalid", "true");
    email.classList.add("is-invalid");
  }

  function clearAlert() {
    if (!alertBox) return;
    alertBox.hidden = true;
    if (alertText) alertText.textContent = "";
  }

  function showAlert(message) {
    if (!alertBox || !alertText) return;
    alertText.textContent = message;
    alertBox.hidden = false;
    alertBox.focus({ preventScroll: true });
  }

  /** @returns {boolean} */
  function validate() {
    const value = email.value.trim();
    if (!value) {
      setFieldError("Email is required.");
      return false;
    }
    if (!EMAIL_RE.test(value)) {
      setFieldError("Enter a valid email address.");
      return false;
    }
    setFieldError("");
    return true;
  }

  function setBusy(next) {
    busy = next;
    submit.disabled = next;
    submit.setAttribute("aria-busy", String(next));
    if (spinner) spinner.hidden = !next;
    buttonLabel.textContent = next ? "Sending…" : originalLabel;
    if (status) status.textContent = next ? "Sending reset link" : "";
  }

  function showSuccess() {
    setBusy(false);
    if (spinner) spinner.hidden = true;
    setFieldError("");

    form.hidden = true;
    if (lede) lede.hidden = true;
    if (alt) alt.hidden = true;
    if (returnLink) returnLink.hidden = false;

    success.hidden = false;
    success.focus({ preventScroll: true });
    if (status) status.textContent = "Reset instructions sent.";

    // Keep the URL shareable/reload-safe without a server round trip.
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("sent", "1");
      window.history.replaceState(null, "", url);
    } catch (_) {
      /* history not available — harmless */
    }
  }

  /* Live feedback: re-check while correcting, format-check on blur. */
  email.addEventListener("input", () => {
    clearAlert();
    if (email.getAttribute("aria-invalid") === "true") validate();
  });

  email.addEventListener("blur", () => {
    if (email.value.trim()) validate();
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (busy) return;

    clearAlert();
    if (!validate()) {
      email.focus();
      return;
    }

    setBusy(true);

    fetch(form.action, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...(csrfToken() ? { "x-csrf-token": csrfToken() } : {}),
      },
      credentials: "same-origin",
      body: JSON.stringify({ email: email.value.trim() }),
    })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(body.error || "Something went wrong. Please try again.");
        }
        return body;
      })
      .then(showSuccess)
      .catch((error) => {
        setBusy(false);
        const message =
          error instanceof TypeError
            ? "We couldn’t reach the server. Check your connection and try again."
            : error.message || "Something went wrong. Please try again.";
        showAlert(message);
      });
  });
})();
