/**
 * LocalPros · location.js
 * Location selector modal (open/close, filter, select, custom area) and the
 * Geolocation API "Use My Location" flow with graceful fallbacks.
 */
(function () {
  "use strict";

  const LP = window.LP;
  if (!LP) return;

  const modal = LP.$("#location-modal");
  const pill = LP.$("#location-pill");
  const locationLabel = LP.$("#location-label");
  const addressInput = LP.$("#address-input");
  const searchInput = LP.$("#location-search");
  const list = LP.$("#location-list");
  const emptyMsg = LP.$("#location-empty");
  const customForm = LP.$("#custom-location-form");
  const customInput = LP.$("#custom-location");
  const gpsBtn = LP.$("#gps-btn");
  const modalGps = LP.$("#modal-gps");

  let lastFocused = null;

  /* ------------------------------------------------------- persistence */
  const saved = LP.storage.get("lp.location", null);
  if (saved && saved.area && saved.city) LP.state.location = saved;

  const applyLocation = (loc, { announce = true } = {}) => {
    LP.state.location = loc;
    LP.storage.set("lp.location", loc);

    const pretty = LP.fmtLocation(loc);
    if (locationLabel) locationLabel.textContent = pretty;
    if (addressInput) addressInput.value = pretty;

    // Reflect selection inside the modal list.
    LP.$$(".location-option", modal).forEach((btn) => {
      btn.classList.toggle(
        "is-active",
        btn.dataset.area === loc.area && btn.dataset.city === loc.city
      );
    });

    LP.events.emit("location:change", loc);

    // Refresh an existing search result line with the new area.
    if (LP.state.category) LP.runSearch({ location: loc, source: "location" });
    else if (announce) LP.toast(`Location set to ${pretty}`, { type: "success" });
  };

  /* ------------------------------------------------------ modal wiring */
  const focusables = () =>
    LP.$$(
      'button:not([disabled]):not([hidden]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
      modal
    ).filter((el) => el.offsetParent !== null);

  const openModal = () => {
    if (!modal) return;
    lastFocused = document.activeElement;
    modal.hidden = false;
    document.body.classList.add("is-locked");
    // Highlight the active option, then focus the search field.
    applyLocation(LP.state.location, { announce: false });
    if (searchInput) {
      searchInput.value = "";
      filterList("");
      setTimeout(() => searchInput.focus(), 60);
    }
  };

  const closeModal = () => {
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    document.body.classList.remove("is-locked");
    if (lastFocused && lastFocused.focus) lastFocused.focus();
  };

  if (pill) pill.addEventListener("click", openModal);

  if (modal) {
    modal.addEventListener("click", (e) => {
      if (e.target.closest("[data-close-modal]")) closeModal();
    });

    document.addEventListener("keydown", (e) => {
      if (modal.hidden) return;
      if (e.key === "Escape") {
        closeModal();
        return;
      }
      // Simple focus trap.
      if (e.key === "Tab") {
        const items = focusables();
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    });
  }

  /* ----------------------------------------------- area list filtering */
  function filterList(query) {
    if (!list) return;
    const q = query.trim().toLowerCase();
    let shown = 0;

    LP.$$("li", list).forEach((li) => {
      const isGroup = li.classList.contains("location-list__group");
      const text = li.textContent.toLowerCase();
      const match = !q || (isGroup ? false : text.includes(q));
      li.hidden = !match;
      if (!isGroup && match) shown++;
    });

    // Show group headers only when the list isn't being filtered aggressively.
    if (q) {
      LP.$$(".location-list__group", list).forEach((g) => (g.hidden = true));
    }
    if (emptyMsg) emptyMsg.hidden = shown !== 0;
  }

  if (searchInput) {
    searchInput.addEventListener("input", () => filterList(searchInput.value));
  }

  /* -------------------------------------------------- area selection */
  if (list) {
    list.addEventListener("click", (e) => {
      const btn = e.target.closest(".location-option");
      if (!btn) return;
      applyLocation({ area: btn.dataset.area, city: btn.dataset.city });
      closeModal();
    });
  }

  /* ------------------------------------------------- custom area save */
  if (customForm) {
    customForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const value = (customInput && customInput.value.trim()) || "";
      if (!value) {
        LP.toast("Type an area name first, e.g. “Utako, Abuja”.", { type: "error" });
        if (customInput) customInput.focus();
        return;
      }
      const [area, city] = value.split(",").map((s) => s.trim());
      applyLocation({ area: area || value, city: city || "Nigeria" });
      if (customInput) customInput.value = "";
      closeModal();
    });
  }

  /* ---------------------------------------------------------
     Geolocation API — "Use My Location" with fallback handling
     --------------------------------------------------------- */
  const setLocating = (busy) => {
    [gpsBtn, modalGps].forEach((btn) => btn && btn.classList.toggle("is-loading", busy));
    if (gpsBtn) gpsBtn.disabled = busy;
    if (modalGps) modalGps.disabled = busy;
  };

  const handleGeoError = (err) => {
    setLocating(false);
    const messages = {
      1: "Location permission denied — type your area instead.",
      2: "Your position is unavailable right now — try typing your area.",
      3: "Location request timed out — try again or type your area.",
    };
    LP.toast(messages[err && err.code] || "Couldn't detect your location — type your area instead.", {
      type: "error",
      duration: 4200,
    });
    closeModal();
    if (addressInput) {
      setTimeout(() => {
        addressInput.focus();
        addressInput.select();
      }, 120);
    }
  };

  const requestGeolocation = () => {
    if (!("geolocation" in navigator)) {
      LP.toast("This browser can't detect location — enter your area manually.", {
        type: "error",
        duration: 4200,
      });
      closeModal();
      if (addressInput) addressInput.focus();
      return;
    }

    setLocating(true);
    LP.toast("Detecting your location…");

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const { latitude, longitude } = pos.coords;
        // Keep lat/lng in shared state so LP.runSearch sends a spatial
        // query (/api/search?lat=&lng=) instead of a plain text search.
        applyLocation({ area: "Current Location", city: "GPS", lat: latitude, lng: longitude });
        if (addressInput) addressInput.value = `Current Location (${latitude.toFixed(3)}, ${longitude.toFixed(3)})`;
        closeModal();
        LP.toast("Location detected — showing pros near you.", { type: "success" });
      },
      handleGeoError,
      { enableHighAccuracy: false, timeout: 9000, maximumAge: 300000 }
    );
  };

  if (gpsBtn) gpsBtn.addEventListener("click", requestGeolocation);
  if (modalGps) modalGps.addEventListener("click", requestGeolocation);

  /* ------------------------------------------------ manual address entry */
  if (addressInput) {
    addressInput.addEventListener("change", () => {
      const value = addressInput.value.trim();
      if (!value) return;
      const [area, city] = value.split(",").map((s) => s.trim());
      applyLocation({ area: area || value, city: city || "Nigeria" }, { announce: false });
    });
  }

  /* --------------------------------------------------------- bootstrap */
  applyLocation(LP.state.location, { announce: false });
})();
