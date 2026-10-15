/**
 * LocalPros · core.js
 * Shared namespace, state, tiny event bus and UI utilities.
 * Loaded first (classic script, file:// friendly) — exposes `window.LP`.
 */
(function () {
  "use strict";

  const LP = (window.LP = window.LP || {});

  /* ---------------------------------------------------------------- state */
  LP.state = {
    location: { area: "Wuse Zone 2", city: "Abuja" },
    category: "",
  };

  LP.storage = {
    get(key, fallback) {
      try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
      } catch (_) {
        return fallback;
      }
    },
    set(key, value) {
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch (_) {
        /* private mode / disabled storage — ignore */
      }
    },
  };

  /* ----------------------------------------------------------------- csrf */
  // The server renders a per-session token into <meta name="csrf-token">.
  // Double-submit cookie pattern: we echo it back via the x-csrf-token header
  // on every unsafe request (POST/PUT/DELETE).
  LP.csrfToken = () => {
    const meta = document.querySelector('meta[name="csrf-token"]');
    return meta ? meta.getAttribute("content") || "" : "";
  };

  LP.csrfHeader = () => {
    const token = LP.csrfToken();
    return token ? { "x-csrf-token": token } : {};
  };

  /* ------------------------------------------------------------- demo mode */
  // The server renders <meta name="lp-demo" content="true|false">. The local
  // search simulation is only ever used when demo mode is on.
  LP.demoMode = (() => {
    const meta = document.querySelector('meta[name="lp-demo"]');
    return meta ? meta.getAttribute("content") === "true" : false;
  })();

  /* ------------------------------------------------- clear caches on logout */
  // After logout the server redirects to /?signedout=1. Ask the service worker
  // to drop its caches (and clear them directly as a fallback), then tidy the
  // URL so the marker doesn't linger or get bookmarked.
  (() => {
    if (typeof location === "undefined" || !location.search) return;
    const params = new URLSearchParams(location.search);
    if (params.get("signedout") !== "1") return;

    if (navigator.serviceWorker && navigator.serviceWorker.controller) {
      navigator.serviceWorker.controller.postMessage({ type: "CLEAR_CACHES" });
    }
    if (window.caches && typeof caches.keys === "function") {
      caches.keys().then((keys) => keys.forEach((key) => caches.delete(key)));
    }

    params.delete("signedout");
    const qs = params.toString();
    history.replaceState(
      null,
      "",
      location.pathname + (qs ? "?" + qs : "") + location.hash
    );
  })();

  /* ------------------------------------------------------------- pub/sub */
  const listeners = Object.create(null);

  LP.events = {
    on(type, fn) {
      (listeners[type] = listeners[type] || []).push(fn);
      return () => LP.events.off(type, fn);
    },
    off(type, fn) {
      if (!listeners[type]) return;
      listeners[type] = listeners[type].filter((f) => f !== fn);
    },
    emit(type, detail) {
      (listeners[type] || []).forEach((fn) => {
        try {
          fn(detail);
        } catch (err) {
          console.error("[LP] event handler failed:", type, err);
        }
      });
    },
  };

  /* -------------------------------------------------------------- helpers */
  LP.$ = (sel, root) => (root || document).querySelector(sel);
  LP.$$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  LP.fmtLocation = (loc) => `${loc.area}, ${loc.city}`;

  /** Deterministic pseudo-random count so results feel stable per category+area. */
  LP.prosCountFor = (category, location) => {
    const seed = `${category}|${location.area}|${location.city}`;
    let hash = 0;
    for (let i = 0; i < seed.length; i++) {
      hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
    }
    return 12 + (hash % 87); // 12 – 98 pros
  };

  /** Safe MediaQueryList (never throws; neutral object when unsupported). */
  LP.mediaQuery = (query) =>
    typeof window.matchMedia === "function"
      ? window.matchMedia(query)
      : { matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} };

  const reduceMotion = LP.mediaQuery("(prefers-reduced-motion: reduce)");
  LP.scrollBehavior = () => (reduceMotion.matches ? "auto" : "smooth");

  LP.scrollTo = (target) => {
    const el = typeof target === "string" ? LP.$(target) : target;
    if (!el) return;
    el.scrollIntoView({ behavior: LP.scrollBehavior(), block: "start" });
  };

  /* ---------------------------------------------------------------- toast */
  let toastTimer = null;

  /**
   * Show a transient status message.
   * @param {string} message
   * @param {{type?: "success"|"error"|"default", duration?: number}} opts
   */
  LP.toast = (message, opts = {}) => {
    const el = LP.$("#toast");
    if (!el) return;
    const { type = "default", duration = 3400 } = opts;

    el.hidden = false;
    el.textContent = message;
    el.className = `toast toast--${type}`;

    // Force reflow so the entrance transition always plays.
    void el.offsetWidth;
    el.classList.add("is-visible");

    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove("is-visible");
      setTimeout(() => {
        el.hidden = true;
      }, 260);
    }, duration);
  };

  /* --------------------------------------------------- real backend search */
  /**
   * Query the real backend: GET /api/search?category=&lat=&lng=&radius=
   * Resolves to the parsed JSON result, or null when the server is
   * unreachable/errors (the caller falls back to the simulation).
   */
  LP.searchBackend = async ({ category, location, radius = 3 } = {}) => {
    const qs = new URLSearchParams();
    if (category) qs.set("category", category);
    if (location) {
      if (location.lat != null && !Number.isNaN(Number(location.lat))) qs.set("lat", location.lat);
      if (location.lng != null && !Number.isNaN(Number(location.lng))) qs.set("lng", location.lng);
    }
    if (radius) qs.set("radius", radius);

    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 4500) : null;
    try {
      const res = await fetch(`/api/search?${qs.toString()}`, {
        headers: { Accept: "application/json" },
        signal: controller ? controller.signal : undefined,
      });
      if (!res.ok) return null;
      return await res.json();
    } catch (_err) {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  /* --------------------------------------------------- shared search flow */
  /**
   * Hero search: real backend first, simulated fallback. Fills the status
   * line under the search bar, toasts for form submissions, and emits
   * `search:run` so other modules (category highlighting) can react.
   */
  LP.runSearch = ({ category, location, source } = {}) => {
    const cat = (category || LP.state.category || "").trim();
    const loc = location || LP.state.location;
    const status = LP.$("#search-status");

    if (!cat) {
      if (status) {
        status.style.color = "var(--danger)";
        status.textContent = "Pick a service first — try Plumbing, Electrical or Cleaning.";
      }
      const input = LP.$("#category-input");
      if (input) input.focus();
      return false;
    }

    LP.state.category = cat;

    // Fallback that mirrors the old deterministic simulation.
    const showSimulated = () => {
      const count = LP.prosCountFor(cat, loc);
      if (status) {
        status.style.color = "";
        status.innerHTML =
          `Found <strong>${count}</strong> verified <strong>${cat}</strong> pros ` +
          `within 3 km of <strong>${LP.fmtLocation(loc)}</strong>.`;
      }
      LP.events.emit("search:run", { category: cat, location: loc, source, count, simulated: true });
      if (source === "form") {
        LP.toast(`${count} ${cat} pros found near ${LP.fmtLocation(loc)}.`, { type: "success" });
      }
    };

    LP.searchBackend({ category: cat, location: loc }).then((data) => {
      if (!data || !Array.isArray(data.providers)) {
        // Live search failed (e.g. 503). Only simulate in demo mode; otherwise
        // report the outage honestly rather than inventing results.
        if (LP.demoMode) return showSimulated();
        if (status) {
          status.style.color = "var(--danger)";
          status.textContent =
            "Search is temporarily unavailable — please try again in a moment.";
        }
        if (source === "form") {
          LP.toast("Search is temporarily unavailable. Please try again.", { type: "error" });
        }
        LP.events.emit("search:run", {
          category: cat,
          location: loc,
          source,
          count: 0,
          simulated: false,
          error: true,
        });
        return;
      }

      const count = Number.isFinite(data.total) ? data.total : data.providers.length;
      const radiusKm = data.query && data.query.radiusKm ? data.query.radiusKm : 3;

      if (status) {
        status.style.color = "";
        if (data.matched === false) {
          status.innerHTML =
            `<strong>${cat}</strong> isn't listed yet — try <strong>Plumbing</strong>, ` +
            `<strong>Electrical</strong> or <strong>Cleaning</strong>.`;
        } else if (count === 0) {
          status.innerHTML =
            `No <strong>${cat}</strong> pros found nearby yet — try widening the radius ` +
            `or a nearby category.`;
        } else {
          status.innerHTML =
            `Found <strong>${count}</strong> verified <strong>${cat}</strong> pros ` +
            `within <strong>${radiusKm} km</strong> of <strong>${LP.fmtLocation(loc)}</strong>.`;
        }
      }

      LP.events.emit("search:run", { category: cat, location: loc, source, count, simulated: false });
      if (source === "form") {
        LP.toast(`${count} ${cat} pros found near ${LP.fmtLocation(loc)}.`, { type: "success" });
      }
    });

    return true;
  };
})();
