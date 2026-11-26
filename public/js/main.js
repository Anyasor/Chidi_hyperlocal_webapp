/**
 * LocalPros · main.js
 * App bootstrap: wires cross-module behaviour and small page niceties.
 */
(function () {
  "use strict";

  const LP = window.LP;
  if (!LP) return;

  /* ------------------------------------------------------ footer year */
  const yearEl = LP.$("#year");
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  /* --------------------------- prefill category from a shared/typed URL */
  const params = new URLSearchParams(location.search);
  const presetCategory = params.get("service") || params.get("category");
  if (presetCategory) {
    const input = LP.$("#category-input");
    if (input) input.value = presetCategory;
    LP.state.category = presetCategory;
  }

  /* ---------------------------- popular quick category buttons */
  LP.$$(".hero__pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      const cat = btn.dataset.categoryQuick || btn.textContent.trim();
      if (!cat) return;
      const input = LP.$("#category-input");
      if (input) {
        input.value = cat;
        input.focus({ preventScroll: true });
      }
      LP.state.category = cat;
      LP.runSearch({ category: cat, source: "hero-pill" });
    });
  });

  /* --------------------------------- re-run search when location changes */
  LP.events.on("location:change", () => {
    if (LP.state.category) {
      const input = LP.$("#category-input");
      if (input && !input.value) input.value = LP.state.category;
    }
  });

  /* -------------------------------------------------- console branding */
  console.log(
    "%c LocalPros %c hyperlocal marketplace landing page ",
    "background:#2f5cff;color:#fff;font-weight:700;padding:2px 6px;border-radius:4px 0 0 4px",
    "background:#0f172a;color:#93b0ff;padding:2px 6px;border-radius:0 4px 4px 0"
  );
})();
