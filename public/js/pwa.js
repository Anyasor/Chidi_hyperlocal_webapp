/**
 * LocalPros · pwa.js
 * Captures `beforeinstallprompt` for the footer "Install App" button,
 * falls back to browser-menu guidance when the prompt isn't available,
 * and registers the service worker over http(s) only.
 */
(function () {
  "use strict";

  const LP = window.LP;
  if (!LP) return;

  const installBtn = LP.$("#pwa-install");
  let deferredPrompt = null;

  /* --------------------------------------------------- install prompt */
  window.addEventListener("beforeinstallprompt", (e) => {
    // Prevent the mini-infobar and remember the prompt for the footer button.
    e.preventDefault();
    deferredPrompt = e;
    if (installBtn) {
      installBtn.classList.add("is-available");
      installBtn.title = "Install LocalPros on this device";
    }
  });

  if (installBtn) {
    installBtn.addEventListener("click", async () => {
      if (!deferredPrompt) {
        LP.toast(
          'To install: open your browser menu and choose “Add to Home screen” / “Install app”.',
          { duration: 4600 }
        );
        return;
      }
      deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice.catch(() => null);
      if (choice && choice.outcome === "accepted") {
        LP.toast("LocalPros installed — launching from your home screen.", {
          type: "success",
        });
      }
      deferredPrompt = null;
    });
  }

  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    if (installBtn) installBtn.hidden = true;
    LP.toast("LocalPros added to your home screen.", { type: "success" });
  });

  /* --------------------------------------------------- service worker */
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    window.addEventListener("load", () => {
      navigator.serviceWorker
        .register("sw.js", { updateViaCache: "none" })
        .catch((err) => {
          console.warn("[LP] SW registration skipped:", err.message);
        });
    });
  }
})();
