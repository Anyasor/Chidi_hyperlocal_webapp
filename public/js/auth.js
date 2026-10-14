/**
 * LocalPros · auth.js
 * Shared behaviour for signup.html and login.html.
 * Modules: password toggles · role tabs (signup) · client-side validation ·
 *          submit/loading flow · Google OAuth demo handlers · remember-me.
 * Depends on core.js (window.LP — shared toast + storage helpers).
 */
(function () {
  "use strict";

  const LP = window.LP;
  if (!LP) return;

  const page = document.body.dataset.authPage || "";
  const form = LP.$("form");

  /* =================================================================
     1. Password show / hide toggles
     ================================================================= */
  LP.$$("[data-pwd-toggle]").forEach((btn) => {
    const input = document.getElementById(btn.getAttribute("aria-controls"));
    if (!input) return;

    btn.addEventListener("click", () => {
      const revealing = input.type === "password";
      input.type = revealing ? "text" : "password";
      btn.setAttribute("aria-pressed", String(revealing));
      btn.setAttribute("aria-label", revealing ? "Hide password" : "Show password");
      input.focus({ preventScroll: true });
    });
  });

  /* Live password-length hint (min 8 chars) */
  LP.$$("[data-password]").forEach((input) => {
    const field = input.closest(".field");
    const hint = field && LP.$("[data-hint]", field);
    if (!hint) return;

    const syncHint = () => {
      const len = input.value.length;
      if (len === 0) {
        hint.textContent = "Use at least 8 characters.";
        hint.classList.remove("is-valid");
      } else if (len >= 8) {
        hint.textContent = `Looks good — ${len} characters.`;
        hint.classList.add("is-valid");
      } else {
        hint.textContent = `Too short — ${8 - len} more to go.`;
        hint.classList.remove("is-valid");
      }
    };

    input.addEventListener("input", syncHint);
    syncHint();
  });

  /* =================================================================
     2. Role tabs (signup only) — pill tabs swap form content
     ================================================================= */
  const tabs = LP.$$("[data-role-tab]");
  const roleInput = LP.$("#role-input");
  const skillSelect = LP.$("[data-skill-select]");

  const currentRole = () => (roleInput ? roleInput.value : "customer");

  function selectRole(role, { focus = false } = {}) {
    tabs.forEach((tab) => {
      const active = tab.dataset.roleTab === role;
      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
      if (active && focus) tab.focus();
    });

    LP.$$("[data-role-panel]").forEach((panel) => {
      panel.hidden = panel.dataset.rolePanel !== role;
    });

    if (roleInput) roleInput.value = role;

    // The skill dropdown is required only for providers.
    if (skillSelect) {
      if (role === "provider") skillSelect.setAttribute("required", "");
      else {
        skillSelect.removeAttribute("required");
        clearError(skillSelect);
      }
    }

    LP.storage.set("lp.signupRole", role);
  }

  if (tabs.length) {
    tabs.forEach((tab) => {
      tab.addEventListener("click", () => selectRole(tab.dataset.roleTab));
      tab.addEventListener("keydown", (e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        const next = tab.dataset.roleTab === "customer" ? "provider" : "customer";
        selectRole(next, { focus: true });
      });
    });

    // Deep link (?role=provider) wins, then last saved choice.
    const preset = new URLSearchParams(location.search).get("role");
    const initial =
      preset === "provider" || preset === "customer"
        ? preset
        : LP.storage.get("lp.signupRole", "customer");
    selectRole(initial === "provider" ? "provider" : "customer");
  }

  /* =================================================================
     3. Client-side validation
     ================================================================= */
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const digitsOf = (v) => (v.match(/\d/g) || []).length;

  const RULES = {
    name: (v) =>
      v.length >= 2 || "Enter your full name (at least 2 characters).",
    email: (v) =>
      EMAIL_RE.test(v) || "Enter a valid email address, e.g. ada@example.com.",
    phone: (v) =>
      (digitsOf(v) >= 7 && digitsOf(v) <= 15) ||
      "Enter a valid phone number (7–15 digits).",
    identity: (v) =>
      EMAIL_RE.test(v) ||
      digitsOf(v) >= 7 ||
      "Enter a valid email address or phone number.",
    password: (v) =>
      v.length >= 8 || "Password must be at least 8 characters.",
    skill: (v) => v.length > 0 || "Choose your primary skill or profession.",
    terms: (_v, el) => el.checked || "Please accept the Terms & Privacy Policy.",
  };

  // Function declarations (hoisted) — used by the role-tab init above.
  function controlOf(field) {
    return field.querySelector("input, select, textarea");
  }
  function errorOf(field) {
    return LP.$("[data-error]", field);
  }

  function clearError(control) {
    const field = control.closest(".field");
    if (!field) return;
    control.classList.remove("is-invalid");
    const err = errorOf(field);
    if (err) {
      err.hidden = true;
      err.textContent = "";
    }
  }

  function showError(control, message) {
    const field = control.closest(".field");
    if (!field) return;
    control.classList.add("is-invalid");
    control.classList.remove("is-valid");
    const err = errorOf(field);
    if (err) {
      err.textContent = message;
      err.hidden = false;
    }
  }

  /** Validate one .field block. Returns true when valid. */
  function validateField(field) {
    const control = controlOf(field);
    if (!control) return true;

    const type = field.dataset.field;
    const rule = RULES[type];
    if (!rule) return true;

    // Conditional (role-panel) fields: skip while their panel is hidden.
    const panel = field.closest(".role-panel");
    if (panel && panel.hidden) return true;

    const value = control.type === "checkbox" ? "" : control.value.trim();
    const result = rule(value, control);

    if (result === true) {
      control.classList.add("is-valid");
      clearError(control);
      return true;
    }
    showError(control, result);
    return false;
  }

  if (form) {
    // Validate on blur once the user has typed something (format feedback),
    // and clear/re-check errors live while correcting an invalid field.
    form.addEventListener(
      "blur",
      (e) => {
        const control = e.target;
        if (!control.closest || !control.closest(".field")) return;
        if (control.type === "checkbox") return;
        if (control.value.trim()) validateField(control.closest(".field"));
      },
      true
    );

    form.addEventListener("input", (e) => {
      const control = e.target;
      if (!control.closest || !control.closest(".field")) return;
      if (control.classList.contains("is-invalid")) validateField(control.closest(".field"));
      else if (control.classList.contains("is-valid") && control.value.trim()) {
        control.classList.remove("is-valid");
      }
    });

    form.addEventListener("change", (e) => {
      if (e.target.type === "checkbox" && e.target.closest(".field")) {
        validateField(e.target.closest(".field"));
      }
    });

    /* ---------------- submit: validate → loading → success -------------- */
    form.addEventListener("submit", (e) => {
      e.preventDefault();

      const fields = LP.$$("[data-field]", form);
      let firstInvalid = null;

      fields.forEach((field) => {
        if (!validateField(field) && !firstInvalid) {
          firstInvalid = controlOf(field);
        }
      });

      if (firstInvalid) {
        firstInvalid.focus({ preventScroll: false });
        LP.toast("Please fix the highlighted fields.", { type: "error" });
        return;
      }

      const btn = LP.$('button[type="submit"]', form);
      const label = LP.$(".btn-auth__label", btn);
      const original = label.textContent;
      const busyText = page === "signup" ? "Creating account…" : "Logging in…";
      const doneText = page === "signup" ? "Account Created" : "Signed In";

      btn.disabled = true;
      btn.classList.add("is-loading");
      label.innerHTML = '<span class="spinner" aria-hidden="true"></span> ' + busyText;

      const data = Object.fromEntries(new FormData(form).entries());
      const endpoint = page === "signup" ? "/signup" : "/login";

      const errorBox = LP.$(`#${page}-error`);
      if (errorBox) errorBox.hidden = true;

      const resetButton = (delay) =>
        setTimeout(() => {
          btn.disabled = false;
          btn.classList.remove("is-success");
          label.textContent = original;
        }, delay);

      fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json", ...LP.csrfHeader() },
        credentials: "same-origin",
        body: JSON.stringify(data),
      })
        .then(async (res) => {
          const body = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(body.error || "Something went wrong. Please try again.");
          return body;
        })
        .then((body) => {
          btn.classList.remove("is-loading");
          btn.classList.add("is-success");
          label.textContent = doneText;

          const alert = LP.$(`#${page}-alert`);
          if (alert) {
            const msg = LP.$("span", alert);
            if (msg) {
              msg.textContent =
                page === "signup"
                  ? "Account created — welcome to LocalPros!"
                  : "Signed in successfully.";
            }
            alert.hidden = false;
          }

          LP.toast(
            page === "signup"
              ? "Account created — welcome to LocalPros!"
              : "Welcome back! Redirecting to your dashboard…",
            { type: "success" }
          );

          // Remember-me (login): persist or clear the last identity used.
          if (page === "login") {
            const identity = LP.$("#li-identity");
            const remember = LP.$("#li-remember");
            LP.storage.set(
              "lp.rememberedIdentity",
              remember && remember.checked && identity ? identity.value.trim() : ""
            );
          }

          resetButton(2600);

          // Take the user straight to their dashboard (provider vs customer).
          const target = body.redirect || "/customer/dashboard";
          setTimeout(() => {
            window.location.href = target;
          }, 1400);
        })
        .catch((err) => {
          btn.disabled = false;
          btn.classList.remove("is-loading");
          label.textContent = original;

          const message = err.message || "Something went wrong. Please try again.";
          const errorBox = LP.$(`#${page}-error`);
          if (errorBox) {
            const boxText = LP.$(`#${page}-error-text`);
            if (boxText) boxText.textContent = message;
            errorBox.hidden = false;
          }
          LP.toast(message, { type: "error" });
        });
    });
  }

  /* =================================================================
     4. Remember-me prefill (login)
     ================================================================= */
  if (page === "login") {
    const identity = LP.$("#li-identity");
    const remember = LP.$("#li-remember");
    const saved = LP.storage.get("lp.rememberedIdentity", "");
    if (saved && identity) {
      identity.value = saved;
      if (remember) remember.checked = true;
    }
  }

  /* =================================================================
     5. Google OAuth + placeholder links (demo handlers)
     ================================================================= */
  LP.$$("[data-oauth='google']").forEach((btn) => {
    btn.addEventListener("click", () => {
      LP.toast(
        page === "signup"
          ? "Google sign-up would open here — use the form for this demo."
          : "Google sign-in would open here — use the form for this demo."
      );
    });
  });

  LP.$$("[data-demo]").forEach((el) => {
    el.addEventListener("click", (e) => {
      e.preventDefault();
      LP.toast("Not wired up in this demo build.", { type: "error" });
    });
  });
})();
