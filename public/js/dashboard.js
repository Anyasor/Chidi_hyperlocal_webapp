/**
 * LocalPros · dashboard.js
 * Shared behaviour for customer-dashboard.html and provider-dashboard.html.
 * Page is detected via body[data-page] ("customer" | "provider").
 *
 * Modules: sidebar drawer · profile dropdown · modal controller · location
 * selector · notifications · customer (filters, booking, settings) ·
 * provider (availability, lead feed, job stepper, radius) · scroll-spy.
 * Depends on core.js (window.LP — toast, storage, helpers).
 */
(function () {
  "use strict";

  const LP = window.LP;
  if (!LP) return;

  const page = document.body.dataset.page || "";

  /* =================================================================
     1. Lock (body scroll) shared by sidebar + modals
     ================================================================= */
  let sidebarOpen = false;
  let activeModal = null;

  function syncLock() {
    document.body.classList.toggle("is-locked", sidebarOpen || !!activeModal);
  }

  /* =================================================================
     2. Sidebar drawer (custom offcanvas below 992px)
     ================================================================= */
  const sidebar = LP.$("#sidebar");
  const sidebarBackdrop = LP.$("[data-sidebar-backdrop]");
  const sidebarToggle = LP.$("[data-sidebar-open]");

  function setSidebar(open) {
    if (!sidebar) return;
    sidebarOpen = open;
    sidebar.classList.toggle("is-open", open);
    if (sidebarBackdrop) sidebarBackdrop.classList.toggle("is-open", open);
    if (sidebarToggle) sidebarToggle.setAttribute("aria-expanded", String(open));
    syncLock();
    if (open) {
      const closeBtn = LP.$("[data-sidebar-close]", sidebar);
      if (closeBtn) closeBtn.focus({ preventScroll: true });
    }
  }

  if (sidebarToggle) {
    sidebarToggle.addEventListener("click", () => setSidebar(!sidebarOpen));
  }
  LP.$$("[data-sidebar-close]").forEach((btn) =>
    btn.addEventListener("click", () => {
      setSidebar(false);
      if (sidebarToggle) sidebarToggle.focus({ preventScroll: true });
    })
  );
  if (sidebarBackdrop) sidebarBackdrop.addEventListener("click", () => setSidebar(false));

  /* =================================================================
     3. Modal controller (Bootstrap-markup modals, no Bootstrap JS needed)
     ================================================================= */
  const backdrop = LP.$("#lp-backdrop");
  let lastFocused = null;

  function openModal(id) {
    const modal = document.getElementById(id);
    if (!modal) return;
    if (activeModal && activeModal !== modal) closeModal();

    lastFocused = document.activeElement;
    activeModal = modal;
    modal.hidden = false;
    modal.style.display = "block";
    if (backdrop) backdrop.hidden = false;
    void modal.offsetWidth; // reflow so the fade transition plays
    modal.classList.add("show");
    if (backdrop) backdrop.classList.add("show");
    syncLock();

    const focusTarget =
      LP.$("[data-autofocus]", modal) ||
      LP.$('input:not([type="hidden"]), button:not([disabled]), a[href]', modal);
    if (focusTarget) focusTarget.focus({ preventScroll: true });
  }

  function closeModal() {
    const modal = activeModal;
    if (!modal) return;
    activeModal = null;
    modal.classList.remove("show");
    modal.hidden = true;
    modal.style.display = "";
    if (backdrop) {
      backdrop.classList.remove("show");
      backdrop.hidden = true;
    }
    syncLock();
    if (lastFocused && lastFocused.focus) lastFocused.focus({ preventScroll: true });
    lastFocused = null;
  }

  LP.$$("[data-open-modal]").forEach((btn) =>
    btn.addEventListener("click", () => openModal(btn.dataset.openModal))
  );
  LP.$$("[data-close-modal]").forEach((btn) => btn.addEventListener("click", closeModal));
  if (backdrop) backdrop.addEventListener("click", closeModal);

  // Escape closes the topmost layer; Tab is trapped inside an open modal.
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (activeModal) {
        closeModal();
        return;
      }
      if (sidebarOpen) {
        setSidebar(false);
        if (sidebarToggle) sidebarToggle.focus({ preventScroll: true });
      }
      return;
    }
    if (e.key !== "Tab" || !activeModal) return;

    const items = LP.$$(
      'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
      activeModal
    );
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
  });

  /* =================================================================
     4. Profile dropdown (manual .show toggle — works without Bootstrap JS)
     ================================================================= */
  LP.$$("[data-dropdown]").forEach((wrap) => {
    const toggle = LP.$("[data-dropdown-toggle]", wrap);
    const menu = LP.$(".dropdown-menu", wrap);
    if (!toggle || !menu) return;

    const setOpen = (open) => {
      menu.classList.toggle("show", open);
      toggle.setAttribute("aria-expanded", String(open));
    };

    toggle.addEventListener("click", (e) => {
      e.stopPropagation();
      setOpen(!menu.classList.contains("show"));
    });
    menu.addEventListener("click", () => setOpen(false));
    document.addEventListener("click", (e) => {
      if (!wrap.contains(e.target)) setOpen(false);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && menu.classList.contains("show")) setOpen(false);
    });
  });

  /* =================================================================
     5. Notifications + placeholder/demo handlers
     ================================================================= */
  LP.$$("[data-notifications]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const badge = LP.$("#notif-badge", btn);
      const unread = badge && !badge.hidden ? badge.textContent.trim() : "0";
      if (badge) badge.hidden = true;
      btn.setAttribute("aria-label", "Notifications, none unread");
      LP.toast(
        page === "provider"
          ? `${unread} updates: 3 new leads nearby, payout processed.`
          : `${unread} updates: Yusuf is en route, quote ready, review reminder.`
      );
    });
  });

  LP.$$("[data-demo]").forEach((el) => {
    el.addEventListener("click", (e) => {
      e.preventDefault();
      LP.toast("Not wired up in this demo build.", { type: "error" });
    });
  });

  LP.$$("[data-call]").forEach((btn) =>
    btn.addEventListener("click", () => LP.toast("Calling Yusuf Musa — demo only."))
  );
  LP.$$("[data-chat]").forEach((btn) =>
    btn.addEventListener("click", () => LP.toast("Chat would open here — demo only."))
  );

  /* =================================================================
     6. Sidebar nav: active state + scroll-spy
     ================================================================= */
  const navLinks = LP.$$("[data-nav]");
  const sections = LP.$$(".dash-section[id]");

  function setActiveNav(id) {
    navLinks.forEach((link) =>
      link.classList.toggle("is-active", link.getAttribute("href") === "#" + id)
    );
  }

  navLinks.forEach((link) => {
    link.addEventListener("click", (e) => {
      const href = link.getAttribute("href") || "";
      if (href.length < 2 || href[0] !== "#") return;
      e.preventDefault();
      setActiveNav(href.slice(1));
      if (history.replaceState) history.replaceState(null, "", href);
      LP.scrollTo(href);
      setSidebar(false);
    });
  });

  let spyFrame = 0;
  function scrollSpy() {
    if (spyFrame) return;
    spyFrame = requestAnimationFrame(() => {
      spyFrame = 0;
      let current = sections[0];
      sections.forEach((sec) => {
        if (sec.getBoundingClientRect().top <= 140) current = sec;
      });
      if (current) setActiveNav(current.id);
    });
  }
  if (sections.length) {
    window.addEventListener("scroll", scrollSpy, { passive: true });
    scrollSpy();
  }

  /* =================================================================
     7. Location selector (shared — landing state carried over)
     ================================================================= */
  const locationModal = LP.$("#location-modal");
  if (locationModal) {
    const labelEl = LP.$("#location-label");
    const areaField = LP.$("#set-area");
    const searchInput = LP.$("#location-search");
    const list = LP.$("#location-list");
    const emptyMsg = LP.$("#location-empty");

    const saved = LP.storage.get("lp.location", null);
    if (saved && saved.area && saved.city) LP.state.location = saved;

    function applyLocation(loc, { announce = true } = {}) {
      LP.state.location = loc;
      LP.storage.set("lp.location", loc);
      const pretty = LP.fmtLocation(loc);
      if (labelEl) labelEl.textContent = pretty;
      if (areaField) areaField.value = pretty;
      LP.$$(".location-option", locationModal).forEach((btn) => {
        btn.classList.toggle(
          "is-active",
          btn.dataset.area === loc.area && btn.dataset.city === loc.city
        );
      });
      if (announce) LP.toast(`Location set to ${pretty}`, { type: "success" });
    }

    function filterList(query) {
      if (!list) return;
      const q = query.trim().toLowerCase();
      let shown = 0;
      LP.$$("li", list).forEach((li) => {
        const isGroup = li.classList.contains("location-list__group");
        const match = !q || (isGroup ? false : li.textContent.toLowerCase().includes(q));
        li.hidden = !match;
        if (!isGroup && match) shown++;
      });
      LP.$$(".location-list__group", list).forEach((g) => (g.hidden = !!q));
      if (emptyMsg) emptyMsg.hidden = shown !== 0;
    }

    applyLocation(LP.state.location, { announce: false });

    if (searchInput) {
      searchInput.addEventListener("input", () => filterList(searchInput.value));
    }

    if (list) {
      list.addEventListener("click", (e) => {
        const btn = e.target.closest(".location-option");
        if (!btn) return;
        applyLocation({ area: btn.dataset.area, city: btn.dataset.city });
        closeModal();
      });
    }

    LP.$$("[data-gps]", locationModal).forEach((btn) =>
      btn.addEventListener("click", () =>
        LP.toast("Couldn’t detect your location — pick an area instead.", {
          type: "error",
        })
      )
    );
  }

  /* =================================================================
     8. CUSTOMER dashboard
     ================================================================= */
  if (page === "customer") {
    /* ---- bookings filter tabs ---- */
    const tabs = LP.$$("[data-filter]");
    const rows = LP.$$("#bookings tbody tr[data-status]");
    const countEl = LP.$("#bookings-count");
    const card = LP.$("#bookings-card");
    const empty = LP.$("#bookings-empty");

    function applyFilter(value) {
      let shown = 0;
      rows.forEach((row) => {
        const match = value === "all" || row.dataset.status === value;
        row.hidden = !match;
        if (match) shown++;
      });
      if (countEl) countEl.textContent = `Showing ${shown} of ${rows.length} bookings`;
      if (card) card.hidden = shown === 0;
      if (empty) empty.hidden = shown !== 0;
    }

    tabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        tabs.forEach((t) => {
          const on = t === tab;
          t.classList.toggle("is-active", on);
          t.setAttribute("aria-pressed", String(on));
        });
        applyFilter(tab.dataset.filter);
      });
    });

    /* ---- quick book / book again ---- */
    LP.$$("[data-book]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const cat = btn.dataset.book;
        const loc = LP.fmtLocation(LP.state.location);
        LP.toast(
          cat === "General"
            ? `Let’s book a service near ${loc} — opening the job form.`
            : `Finding verified ${cat} pros near ${loc}…`,
          { type: "success" }
        );
        setTimeout(() => {
          window.location.href =
            cat === "General"
              ? "job-post.html"
              : `job-post.html?category=${encodeURIComponent(cat)}`;
        }, 450);
      });
    });

    /* ---- account settings save ---- */
    const settingsForm = LP.$("[data-settings-form]");
    if (settingsForm) {
      settingsForm.addEventListener("submit", (e) => {
        e.preventDefault();
        LP.toast("Profile changes saved.", { type: "success" });
      });
    }
  }

  /* =================================================================
     9. PROVIDER dashboard
     ================================================================= */
  if (page === "provider") {
    /* ---- online / offline availability ---- */
    const statusInput = LP.$("#status-online");
    const statusSwitch = LP.$("#status-switch");
    const statusText = LP.$("#status-text");

    function applyStatus(online, { announce = false } = {}) {
      if (statusInput) statusInput.checked = online;
      if (statusSwitch) statusSwitch.classList.toggle("is-online", online);
      if (statusText) statusText.textContent = online ? "Online" : "Offline";
      document.body.classList.toggle("is-offline", !online);
      LP.storage.set("lp.providerOnline", online);
      if (announce) {
        LP.toast(
          online
            ? "You’re online — sending nearby leads your way."
            : "You’re offline — new leads are paused.",
          { type: online ? "success" : "default" }
        );
      }
    }

    if (statusInput) {
      applyStatus(LP.storage.get("lp.providerOnline", true));
      statusInput.addEventListener("change", () =>
        applyStatus(statusInput.checked, { announce: true })
      );
    }

    /* ---- lead feed: filters, accept / decline, details ---- */
    const leadFeed = LP.$("#lead-feed");
    const leadTabs = LP.$$("[data-lead-filter]");
    const leadsEmpty = LP.$("#leads-empty");

    function refreshLeads() {
      const cards = LP.$$(".lead-card", leadFeed);
      const visible = cards.filter((c) => !c.hidden);
      if (leadsEmpty) leadsEmpty.hidden = visible.length !== 0;
    }

    leadTabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        leadTabs.forEach((t) => {
          const on = t === tab;
          t.classList.toggle("is-active", on);
          t.setAttribute("aria-pressed", String(on));
        });
        const value = tab.dataset.leadFilter;
        LP.$$(".lead-card", leadFeed).forEach((card) => {
          card.hidden = value !== "all" && card.dataset.type !== value;
        });
        refreshLeads();
      });
    });

    function removeLead(card, message, type) {
      if (!card || !card.parentNode) return;
      LP.toast(message, { type });
      card.classList.add("is-leaving");
      const id = card.id;
      setTimeout(() => {
        card.remove();
        const jobModal = LP.$("#job-modal");
        if (jobModal && jobModal.dataset.lead === id) closeModal();
        refreshLeads();
      }, 260);
    }

    if (leadFeed) {
      leadFeed.addEventListener("click", (e) => {
        const card = e.target.closest(".lead-card");
        if (!card) return;

        if (e.target.closest("[data-accept]")) {
          removeLead(card, `${card.dataset.title} accepted — customer notified.`, "success");
          return;
        }
        if (e.target.closest("[data-decline]")) {
          removeLead(card, "Lead declined — you won’t see it again.");
          return;
        }
        if (e.target.closest("[data-open-job]")) {
          const modal = LP.$("#job-modal");
          if (!modal) return;
          const set = (id, value) => {
            const el = LP.$(id, modal);
            if (el) el.textContent = value || "—";
          };
          set("#job-modal-title", card.dataset.title);
          set("#job-modal-desc", card.dataset.desc);
          set("#job-area", card.dataset.area);
          set("#job-distance", card.dataset.distance);
          set("#job-posted", card.dataset.posted);
          set("#job-type", card.dataset.typeLabel);
          set("#job-budget", card.dataset.budget);
          set("#job-duration", card.dataset.duration);
          modal.dataset.lead = card.id;
          openModal("job-modal");
        }
      });
    }

    const modalAccept = LP.$("[data-modal-accept]");
    if (modalAccept) {
      modalAccept.addEventListener("click", () => {
        const modal = LP.$("#job-modal");
        const card = modal ? document.getElementById(modal.dataset.lead) : null;
        if (card) removeLead(card, `${card.dataset.title} accepted — customer notified.`, "success");
        closeModal();
      });
    }

    /* ---- active job stepper: Navigate → Arrived → Complete ---- */
    const STEP_LABELS = ["Navigate", "Mark as Arrived", "Complete Job"];
    const STEP_PILLS = ["Confirmed", "En route", "On site", "Completed"];
    const STEP_PILL_CLASSES = ["pill--confirmed", "pill--confirmed", "pill--pending", "pill--completed"];

    LP.$$("[data-sched-step]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = btn.closest("[data-schedule-item]");
        if (!item) return;
        const pill = LP.$("[data-sched-pill]", item);
        let idx = Number(btn.dataset.index || 0);

        if (idx >= 3) return;
        idx += 1;
        btn.dataset.index = String(idx);

        if (idx <= 2) {
          btn.textContent = STEP_LABELS[idx];
          if (pill) {
            pill.textContent = STEP_PILLS[idx];
            pill.className = "pill " + STEP_PILL_CLASSES[idx];
          }
          if (idx === 1) LP.toast("Route opened — navigate to the customer.");
          return;
        }

        btn.textContent = "Completed";
        btn.disabled = true;
        if (pill) {
          pill.textContent = STEP_PILLS[3];
          pill.className = "pill " + STEP_PILL_CLASSES[3];
        }
        item.classList.add("is-done");
        LP.toast("Job completed — payment released to your wallet.", { type: "success" });
      });
    });

    /* ---- service radius ---- */
    const range = LP.$("#radius-range");
    const rangeOut = LP.$("#radius-out");

    function syncRadius() {
      if (range && rangeOut) rangeOut.textContent = `${range.value} km`;
    }
    if (range) {
      range.addEventListener("input", syncRadius);
      syncRadius();
    }

    const saveRadius = LP.$("[data-save-radius]");
    if (saveRadius) {
      saveRadius.addEventListener("click", () =>
        LP.toast(`Service radius saved — ${range ? range.value : 12} km.`, {
          type: "success",
        })
      );
    }
  }
})();
