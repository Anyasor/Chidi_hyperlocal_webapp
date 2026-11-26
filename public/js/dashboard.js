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
    // The shared site navbar (site-navbar.ejs) is wired by nav.js, which is
    // loaded before this file. Binding it twice would toggle it twice.
    if (wrap.closest(".site-header")) return;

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
    // Close on menu links, but never on the logout form: hiding the menu while
    // the submit button is being activated can swallow the POST in some browsers.
    menu.addEventListener("click", (e) => {
      if (!e.target.closest("form")) setOpen(false);
    });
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
      const unread = badge && !badge.hidden ? Number.parseInt(badge.textContent, 10) || 0 : 0;
      if (unread > 0) {
        LP.toast(`${unread} unread notification${unread === 1 ? "" : "s"}.`, { type: "success" });
      } else {
        LP.toast("You're all caught up — no new notifications.");
      }
    });
  });

  // Placeholder/demo actions. Never bind this to <body> or a layout wrapper:
  // an ancestor click handler calling preventDefault() would kill every form
  // submit and link on the page (the body used to carry data-demo).
  LP.$$("[data-demo]:not(body)").forEach((el) => {
    el.addEventListener("click", (e) => {
      e.preventDefault();
      LP.toast("Not wired up yet.", { type: "error" });
    });
  });

  LP.$$("[data-call]").forEach((btn) =>
    btn.addEventListener("click", () =>
      LP.toast("Calling isn't available yet — use Messages to reach your specialist.")
    )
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
     7. Location selector — the modal lists the customer's saved
        addresses as forms (server-persisted); we only add the GPS hint.
     ================================================================= */
  const locationModal = LP.$("#location-modal");
  if (locationModal) {
    LP.$$("[data-gps]", locationModal).forEach((btn) =>
      btn.addEventListener("click", () =>
        LP.toast("Precise GPS isn't saved yet — pick a saved address instead.", {
          type: "error",
        })
      )
    );
  }

  /* =================================================================
     8. CUSTOMER dashboard
     ================================================================= */
  if (page === "customer") {
    /* ---- bookings filter tabs (real statuses, per-tab empty copy) ---- */
    const tabs = LP.$$("[data-filter]");
    const rows = LP.$$("#bookings tbody tr[data-status]");
    const countEl = LP.$("#bookings-count");
    const card = LP.$("#bookings-card");
    const empty = LP.$("#bookings-empty");
    const emptyTitle = LP.$("#bookings-empty-title");
    const emptyText = LP.$("#bookings-empty-text");
    const emptyCta = LP.$("#bookings-empty-cta");

    const EMPTY_COPY = {
      all: {
        title: "No bookings yet",
        text: "Nothing here yet — book a service to get started.",
        cta: true,
      },
      active: {
        title: "No active bookings",
        text: "You don't have any jobs in progress right now.",
        cta: true,
      },
      completed: {
        title: "No completed bookings",
        text: "Completed jobs will show up here.",
        cta: false,
      },
      canceled: {
        title: "No canceled bookings",
        text: "Good news — nothing has been canceled.",
        cta: false,
      },
    };

    function applyFilter(value) {
      let shown = 0;
      rows.forEach((row) => {
        const match = value === "all" || row.dataset.status === value;
        row.hidden = !match;
        if (match) shown++;
      });

      if (countEl) {
        const total = rows.length;
        countEl.textContent =
          value === "all"
            ? `${total} booking${total === 1 ? "" : "s"}`
            : `Showing ${shown} of ${total} bookings`;
      }

      if (card) card.hidden = shown === 0;
      if (empty) {
        empty.hidden = shown !== 0;
        const copy = EMPTY_COPY[value] || EMPTY_COPY.all;
        if (emptyTitle) emptyTitle.textContent = copy.title;
        if (emptyText) emptyText.textContent = copy.text;
        if (emptyCta) emptyCta.hidden = !copy.cta;
      }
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
  }


  /* =================================================================
     9. PROVIDER dashboard
     ================================================================= */
  if (page === "provider") {
    // The template sets data-mock="true" when it rendered DEMO_MODE fixtures.
    // In that case there is no real job row behind a card, so write actions are
    // simulated locally instead of POSTing to endpoints that would 404.
    const isDemo = document.body.dataset.mock === "true";

    /* ------------------------------------------------------ fetch helper */
    function postJson(url, body) {
      return fetch(url, {
        method: "POST",
        credentials: "same-origin",
        headers: Object.assign(
          { Accept: "application/json", "Content-Type": "application/json" },
          LP.csrfHeader()
        ),
        body: JSON.stringify(body || {}),
      }).then((res) =>
        res
          .json()
          .catch(() => null)
          .then((data) => ({ ok: res.ok, status: res.status, data: data || {} }))
      );
    }

    /* ----------------------------------------------------------- lead feed */
    const leadFeed = LP.$("#lead-feed");
    const leadTabs = LP.$$("[data-lead-filter]");
    const leadsEmpty = LP.$("#leads-empty");
    const overviewLeads = LP.$("[data-overview-leads]");

    function leadCards() {
      return leadFeed ? LP.$$(".lead-card", leadFeed) : [];
    }

    function activeFilter() {
      const active = leadTabs.find((t) => t.classList.contains("is-active"));
      return active ? active.dataset.leadFilter : "all";
    }

    function refreshLeads() {
      const cards = leadCards();
      const visible = cards.filter((c) => !c.hidden);
      if (leadFeed) leadFeed.hidden = cards.length === 0;
      if (leadsEmpty) leadsEmpty.hidden = visible.length !== 0;
      if (overviewLeads) overviewLeads.textContent = String(cards.length);
    }

    function applyLeadFilter(value) {
      leadCards().forEach((card) => {
        card.hidden = value !== "all" && card.dataset.type !== value;
      });
      refreshLeads();
    }

    leadTabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        leadTabs.forEach((t) => {
          const on = t === tab;
          t.classList.toggle("is-active", on);
          t.setAttribute("aria-pressed", String(on));
        });
        applyLeadFilter(tab.dataset.leadFilter);
      });
    });

    refreshLeads();

    /** Animate a lead card out, then drop it from the feed. */
    function removeLead(card, message, type) {
      if (!card || !card.parentNode) return;
      if (message) LP.toast(message, { type: type || "default" });
      const id = card.id;
      card.classList.add("is-leaving");
      setTimeout(() => {
        card.remove();
        const jobModal = LP.$("#job-modal");
        if (jobModal && jobModal.dataset.lead === id) closeModal();
        refreshLeads();
      }, 260);
    }

    /* --------------------------------------------------- accept / decline */
    async function acceptLead(card) {
      if (!card) return;
      const jobId = Number(card.dataset.jobId);

      // Demo fixtures have no database row: simulate the outcome.
      if (isDemo || !jobId) {
        try {
          moveLeadToActiveJobs(card);
          LP.toast(card.dataset.title + " accepted — customer notified.", { type: "success" });
        } catch (e) {
          removeLead(card, card.dataset.title + " accepted — customer notified.", "success");
        }
        return;
      }

      const btn = LP.$("[data-accept]", card);
      if (btn) {
        btn.disabled = true;
        btn.textContent = "Accepting…";
      }

      try {
        // Use fetch() as requested
        let res;
        try {
          res = await fetch("/api/jobs/" + jobId + "/accept", {
            method: "PUT",
            headers: Object.assign(
              {
                "Content-Type": "application/json",
                "Accept": "application/json",
              },
              LP.csrfHeader()
            ),
            credentials: "same-origin",
          });
        } catch (e) {
          // Fallback to existing endpoint
          res = await postJson("/provider/jobs/" + jobId + "/accept", {});
          if (res.ok) {
            removeLead(card, res.data.message || "Accepted — it’s now in Active Jobs.", "success");
            setTimeout(() => window.location.assign("/provider/dashboard#leads"), 800);
            return;
          }
          if (res.status === 409) {
            removeLead(card, res.data.error || "This job was just taken by another provider.", "error");
            setTimeout(() => window.location.reload(), 800);
            return;
          }
          if (res.status === 401) {
            window.location.assign("/login");
            return;
          }
          throw new Error(res.data.error || "Could not accept this job.");
        }

        if (res.ok) {
          // On success (200), remove the card from "Nearby Job Leads" section
          // and inject it into the "Active Jobs" tab using the returned row
          // (which includes the now-disclosable address).
          try {
            const payload = await res.json().catch(() => ({}));
            const acceptedJob = payload && payload.job;
            moveLeadToActiveJobs(card, acceptedJob);
            // The accept endpoint normally returns the full row (address
            // included). If it did not, re-read the server-rendered dashboard
            // instead of leaving the placeholder where the address should be.
            if (!acceptedJob || !acceptedJob.address) {
              setTimeout(() => window.location.reload(), 600);
            }
            LP.toast("Accepted — it’s now in Active Jobs.", { type: "success" });
            // Switch to Active Jobs tab
            const activeTab = document.querySelector('.sidebar-link[href="#leads"]');
            if (activeTab) activeTab.click();
          } catch (e) {
            removeLead(card, "Accepted — it’s now in Active Jobs.", "success");
            setTimeout(() => window.location.assign("/provider/dashboard#leads"), 800);
          }
          return;
        }

        if (res.status === 401) {
          window.location.assign("/login");
          return;
        }

        if (res.status === 409) {
          // On conflict (409), show a notice that the lead was already taken and refresh the feed.
          LP.toast("This job was just taken by another provider.", { type: "error" });
          removeLead(card, "This job was just taken by another provider.", "error");
          setTimeout(() => window.location.reload(), 600);
          return;
        }

        let errMsg = "Could not accept this job.";
        try {
          const data = await res.json();
          if (data && data.error) errMsg = data.error;
        } catch (e) {}
        throw new Error(errMsg);
      } catch (error) {
        if (btn) {
          btn.disabled = false;
          btn.textContent = "Accept Job";
        }
        LP.toast(error.message || "Could not accept this job. Please try again.", {
          type: "error",
        });
      }
    }

    function showEmptyActiveState() {
      const section = document.getElementById('leads');
      if (!section || section.querySelector('.empty-state')) return;
      const list = section.querySelector('.schedule-list');
      if (list && list.children.length) return;

      const card = document.createElement('div');
      card.className = 'lp-card';
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      const title = document.createElement('p');
      title.className = 'empty-state__title';
      title.textContent = 'No active jobs';
      const text = document.createElement('p');
      text.className = 'empty-state__text';
      text.textContent = 'Accepted jobs appear here with their status, address and customer thread.';
      empty.append(title, text);
      card.appendChild(empty);

      const holder = list ? list.closest('.lp-card') : null;
      if (holder) holder.replaceWith(card);
      else section.appendChild(card);
    }

    function updateScheduleCounts() {
      const count = document.querySelectorAll('#leads .schedule-item').length;
      const chip = document.getElementById('jobs-chip');
      if (chip) chip.textContent = count + ' jobs';
      const navJobs = document.getElementById('nav-jobs-count');
      if (navJobs) navJobs.textContent = String(count);
    }

    function moveLeadToActiveJobs(card, job) {
      if (!card) return;
      // Remove from nearby leads
      card.remove();
      refreshLeads();

      const section = document.getElementById('leads');
      if (!section) return;

      // When there were no active jobs before, the server renders an empty
      // state instead of a .schedule-list. Create one so the accepted job has
      // somewhere to go.
      let scheduleList = section.querySelector('.schedule-list');
      if (!scheduleList) {
        const empty = section.querySelector('.empty-state');
        if (empty) empty.remove();
        const holder = document.createElement('div');
        holder.className = 'lp-card lp-card__body';
        scheduleList = document.createElement('div');
        scheduleList.className = 'schedule-list';
        holder.appendChild(scheduleList);
        section.appendChild(holder);
      }

      // `job` is the row returned by the accept endpoint — it already contains
      // the address that is now safe to reveal. Never leave it blank.
      const jobData = job || {};
      const jobId = jobData.id || card.dataset.jobId || '';
      const title = jobData.title || card.dataset.title ||
        (card.querySelector('.lead-card__title') || {}).textContent || 'Job';
      const address = jobData.address || 'Address shared privately with the customer';
      const hasCoords = jobData.lat != null && jobData.lng != null &&
        Number.isFinite(Number(jobData.lat)) && Number.isFinite(Number(jobData.lng));
      // Typed addresses have no GPS pin; Maps can still navigate to the text.
      const mapDestination = hasCoords
        ? Number(jobData.lat) + ',' + Number(jobData.lng)
        : (jobData.address && jobData.address !== 'Address shared privately with the customer'
          ? jobData.address
          : '');

      const item = document.createElement('div');
      item.className = 'schedule-item';
      item.setAttribute('data-schedule-item', '');
      if (jobId) item.setAttribute('data-job-id', jobId);

      const add = (className, text) => {
        const el = document.createElement('div');
        el.className = className;
        el.textContent = text || '';
        return el;
      };
      item.appendChild(add('schedule-item__time', 'Now'));
      item.appendChild(add('schedule-item__title', title));
      item.appendChild(add('schedule-item__addr', address));

      const pillWrap = document.createElement('div');
      pillWrap.className = 'schedule-item__pill';
      const pill = document.createElement('span');
      pill.className = 'pill pill--confirmed';
      pill.textContent = 'Confirmed';
      pillWrap.appendChild(pill);
      item.appendChild(pillWrap);

      const actions = document.createElement('div');
      actions.className = 'schedule-item__actions';
      if (mapDestination) {
        const nav = document.createElement('a');
        nav.className = 'btn btn-primary btn-sm';
        nav.href = 'https://www.google.com/maps/dir/?api=1&destination=' +
          encodeURIComponent(mapDestination);
        nav.target = '_blank';
        nav.rel = 'noopener noreferrer';
        nav.textContent = 'Navigate';
        actions.appendChild(nav);
      }
      const start = document.createElement('button');
      start.className = 'btn btn-soft btn-sm';
      start.type = 'button';
      start.setAttribute('data-status-to', 'in_progress');
      start.textContent = 'Start job';
      actions.appendChild(start);
      if (jobData.conversation_id) {
        const message = document.createElement('a');
        message.className = 'btn btn-ghost btn-sm';
        message.href = '/messages/' + encodeURIComponent(jobData.conversation_id);
        message.textContent = 'Message customer';
        actions.appendChild(message);
      }
      item.appendChild(actions);
      addDeleteButton(item);

      scheduleList.prepend(item);
      updateScheduleCounts();
    }

    async function declineLead(card) {
      if (!card) return;
      const jobId = Number(card.dataset.jobId);

      if (isDemo || !jobId) {
        removeLead(card, "Lead declined — you won’t see it again.");
        return;
      }

      const btn = LP.$("[data-decline]", card);
      if (btn) btn.disabled = true;

      try {
        const res = await postJson("/provider/jobs/" + jobId + "/decline", {});
        if (!res.ok) throw new Error(res.data.error || "Could not decline this lead.");
        removeLead(card, "Lead declined — you won’t see it again.");
      } catch (error) {
        if (btn) btn.disabled = false;
        LP.toast(error.message || "Could not decline this lead. Please try again.", {
          type: "error",
        });
      }
    }

    /* ------------------------------------------------------ feed bindings */
    if (leadFeed) {
      leadFeed.addEventListener("click", (e) => {
        const card = e.target.closest(".lead-card");
        if (!card) return;

        if (e.target.closest("[data-accept]")) {
          acceptLead(card);
          return;
        }
        if (e.target.closest("[data-decline]")) {
          declineLead(card);
          return;
        }
        if (e.target.closest("[data-open-job]")) {
          const modal = LP.$("#job-modal");
          if (!modal) return;
          const set = (sel, value) => {
            const el = LP.$(sel, modal);
            if (el) el.textContent = value || "—";
          };
          set("#job-modal-title", card.dataset.title);
          set("#job-modal-desc", card.dataset.desc);
          set("#job-customer", card.dataset.customer);
          set("#job-distance", card.dataset.distance);
          set("#job-posted", card.dataset.posted);
          set("#job-type", card.dataset.typeLabel);
          set("#job-budget", card.dataset.budget);
          set("#job-duration", card.dataset.duration);
          modal.dataset.lead = card.id;
          const acceptBtn = LP.$("[data-modal-accept]", modal);
          if (acceptBtn) acceptBtn.dataset.jobId = card.dataset.jobId || "";
          openModal("job-modal");
        }
      });
    }

    const modalAccept = LP.$("[data-modal-accept]");
    if (modalAccept) {
      modalAccept.addEventListener("click", () => {
        const modal = LP.$("#job-modal");
        const card = modal ? document.getElementById(modal.dataset.lead) : null;
        closeModal();
        if (card) acceptLead(card);
      });
    }

    /* ------------------------------------------- active job status buttons */
    function scheduleItem(jobId) {
      return document.querySelector(
        '.schedule-item[data-job-id="' + Number(jobId) + '"]'
      );
    }

    function setSchedulePill(item, label, pillClass) {
      const pill = LP.$("[data-sched-pill]", item);
      if (!pill) return;
      pill.textContent = label;
      pill.className = pillClass;
    }

    function setMilestoneChip(item, label) {
      const wrap = LP.$(".schedule-item__pill", item);
      if (!wrap) return;
      let chip = LP.$("[data-milestone-chip]", wrap);
      if (!chip) {
        chip = document.createElement("span");
        chip.className = "chip chip--amber";
        chip.setAttribute("data-milestone-chip", "");
        wrap.appendChild(chip);
      }
      chip.textContent = label;
      chip.hidden = !label;
    }

    function addDeleteButton(item) {
      if (!item || item.querySelector('[data-delete-job]')) return;
      const actions = LP.$('.schedule-item__actions', item);
      if (!actions) return;
      const del = document.createElement('button');
      del.className = 'btn btn-danger btn-sm';
      del.type = 'button';
      del.setAttribute('data-delete-job', '');
      del.title = 'Remove this job from your dashboard';
      del.textContent = 'Delete';
      actions.appendChild(del);
    }

    function decrementStat(name) {
      const el = LP.$('[data-stat="' + name + '"]');
      if (!el) return;
      const value = Number.parseInt(el.textContent, 10);
      if (Number.isFinite(value)) el.textContent = String(Math.max(0, value - 1));
    }

    function removeScheduleItem(item, message, type) {
      const pill = LP.$('[data-sched-pill]', item);
      const wasCompleted = Boolean(pill && /completed/i.test(pill.textContent));
      item.remove();
      decrementStat(wasCompleted ? 'completed' : 'active');
      updateScheduleCounts();
      showEmptyActiveState();
      LP.toast(message, { type: type || 'success' });
    }

    async function deleteJob(item) {
      if (!window.confirm(
        'Remove this job from your dashboard? The customer keeps their record.'
      )) return;

      const btn = item.querySelector('[data-delete-job]');
      if (isDemo) {
        removeScheduleItem(item, 'Demo: job removed from your dashboard.');
        return;
      }

      const jobId = Number(item.dataset.jobId);
      if (!jobId) return;

      if (btn) btn.disabled = true;
      try {
        const res = await postJson('/provider/jobs/' + jobId + '/delete', {});
        if (res.status === 401) {
          window.location.assign('/login');
          return;
        }
        if (!res.ok) throw new Error(res.data.error || 'Could not remove this job.');
        removeScheduleItem(item, res.data.message || 'Job removed from your dashboard.');
      } catch (error) {
        if (btn) btn.disabled = false;
        LP.toast(error.message || 'Could not remove this job. Please try again.', {
          type: 'error',
        });
      }
    }

    async function changeStatus(item, payload) {
      const jobId = Number(item.dataset.jobId);
      const buttons = LP.$$("[data-status-to], [data-milestone]", item);

      if (isDemo || !jobId) {
        if (payload.to === "in_progress") setSchedulePill(item, "In Progress", "pill pill--info");
        if (payload.to === "completed") {
          setSchedulePill(item, "Completed", "pill pill--completed");
          item.classList.add("is-done");
          addDeleteButton(item);
        }
        if (payload.milestone === "on_the_way") setMilestoneChip(item, "En route");
        if (payload.milestone === "arrived") setMilestoneChip(item, "On site");
        return;
      }

      buttons.forEach((b) => {
        b.disabled = true;
      });

      try {
        const res = await postJson("/provider/jobs/" + jobId + "/status", payload);
        if (!res.ok) throw new Error(res.data.error || "Could not update this job.");

        const data = res.data;
        if (data.status) {
          const pillClass =
            data.status === "completed"
              ? "pill pill--completed"
              : data.status === "in_progress"
                ? "pill pill--info"
                : "pill pill--confirmed";
          setSchedulePill(item, data.statusLabel || data.status, pillClass);
          item.classList.toggle("is-done", data.status === "completed");
        }
        if (data.milestone) {
          setMilestoneChip(item, data.milestoneLabel || data.milestone);
        }

        // A completed job has no further actions.
        if (data.status === "completed") {
          buttons.forEach((b) => {
            if (b.hasAttribute("data-status-to")) b.remove();
            else b.disabled = true;
          });
          addDeleteButton(item);
        } else {
          buttons.forEach((b) => {
            b.disabled = false;
          });
        }

        LP.toast(data.message || "Job updated — the customer has been notified.", {
          type: "success",
        });
      } catch (error) {
        // Roll back: the server rejected the change, so leave the UI untouched.
        buttons.forEach((b) => {
          b.disabled = false;
        });
        LP.toast(error.message || "Could not update this job. Please try again.", {
          type: "error",
        });
      }
    }

    LP.$$("[data-schedule-item]").forEach((item) => {
      item.addEventListener("click", (e) => {
        const statusBtn = e.target.closest("[data-status-to]");
        if (statusBtn) {
          changeStatus(item, { to: statusBtn.dataset.statusTo });
          return;
        }
        const milestoneBtn = e.target.closest("[data-milestone]");
        if (milestoneBtn) {
          changeStatus(item, { milestone: milestoneBtn.dataset.milestone });
        }
      });
    });

    // Delegated so it also works on rows injected after accepting a lead.
    document.addEventListener("click", (e) => {
      const deleteBtn = e.target.closest("[data-delete-job]");
      if (!deleteBtn) return;
      const item = deleteBtn.closest("[data-schedule-item]");
      if (item) deleteJob(item);
    });

    /* ------------------------------------------------- service-area form */
    const range = LP.$("#sa-radius");
    const radiusOutput = LP.$("[data-radius-output]");
    if (range) {
      const syncRadius = () => {
        if (radiusOutput) radiusOutput.textContent = range.value + " km";
      };
      range.addEventListener("input", syncRadius);
      syncRadius();
    }

    const gpsBtn = LP.$("[data-gps-location]");
    if (gpsBtn) {
      gpsBtn.addEventListener("click", () => {
        if (!navigator.geolocation) {
          LP.toast("This browser cannot share your location.", { type: "error" });
          return;
        }
        gpsBtn.disabled = true;
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            gpsBtn.disabled = false;
            const lat = LP.$("#sa-lat");
            const lng = LP.$("#sa-lng");
            if (lat) lat.value = pos.coords.latitude.toFixed(5);
            if (lng) lng.value = pos.coords.longitude.toFixed(5);
            LP.toast("Location filled in — review and save.", { type: "success" });
          },
          () => {
            gpsBtn.disabled = false;
            LP.toast("Could not read your location. Enter the coordinates manually.", {
              type: "error",
            });
          },
          { enableHighAccuracy: true, timeout: 8000 }
        );
      });
    }

    // "Refresh feed" re-reads every number from the database.
    const refreshBtn = LP.$("[data-refresh-feed]");
    if (refreshBtn) {
      refreshBtn.addEventListener("click", async (e) => {
        e.preventDefault();
        try {
          const res = await fetch('/api/provider/leads', {
            method: 'GET',
            headers: { 'Accept': 'application/json' },
            credentials: 'same-origin'
          });
          if (res.ok) {
            const data = await res.json();
            const leads = data.leads || data || [];
            const feed = document.getElementById('lead-feed');
            const empty = document.getElementById('leads-empty');
            if (feed) {
              feed.innerHTML = '';
              if (!Array.isArray(leads) || leads.length === 0) {
                feed.hidden = true;
                if (empty) empty.hidden = false;
              } else {
                feed.hidden = false;
                if (empty) empty.hidden = true;
                leads.forEach((job) => {
                  const jobId = job.job_id || job.id;
                  const card = document.createElement('div');
                  card.className = 'lead-card card mb-3';
                  if (jobId) card.setAttribute('data-job-id', jobId);
                  let meta = '';
                  if (job.distance_km != null) meta += job.distance_km + ' km away';
                  if (job.created_at) {
                    if (meta) meta += ' · ';
                    try {
                      const d = new Date(job.created_at);
                      meta += 'Posted ' + d.toLocaleString();
                    } catch (err) {
                      meta += 'Posted';
                    }
                  }
                  card.innerHTML = '<div class="card-body">' +
                    '<h5 class="card-title">' + (job.title || '') + '</h5>' +
                    '<p class="card-text">' + meta + '</p>' +
                    '<button class="btn btn-primary" type="button" data-accept data-job-id="' + jobId + '">Accept Lead</button>' +
                    '</div>';
                  feed.appendChild(card);
                });
              }
              if (typeof refreshLeads === 'function') refreshLeads();
            }
            if (typeof LP !== 'undefined' && LP.toast) {
              LP.toast('Feed refreshed.', { type: 'success' });
            }
            return;
          }
        } catch (err) {
          // ignore
        }
        window.location.reload();
      });
    }
  }

  /* =================================================================
     10. Profile strength bars (width comes from data-value, never markup)
     ================================================================= */
  LP.$$("[data-progress-bar]").forEach((bar) => {
    const value = Number(bar.dataset.value);
    if (!Number.isFinite(value)) return;
    bar.style.width = Math.max(0, Math.min(100, value)) + "%";
  });

  /* =================================================================
     11. Live updates (Socket.IO) — badges, previews, leads, job status
     ================================================================= */
  (function initDashboardRealtime() {
    if (!window.io) return;

    const me = Number(document.body.dataset.userId || 0);
    if (!me) return;

    const badge = LP.$("#nav-messages-count");
    const jobsBadge = LP.$("#nav-jobs-count");
    const jobsChip = LP.$("#jobs-chip");
    const notifBadge = LP.$("#notif-badge");

    const socket = window.io({ withCredentials: true });

    /** Reconcile all nav badges with the server (also runs on reconnect). */
    async function syncCounts() {
      try {
        const res = await fetch("/api/nav-counts", {
          credentials: "same-origin",
          headers: { Accept: "application/json" },
        });
        if (!res.ok) return;
        const data = await res.json();

        if (badge) {
          const unread = Number(data.unreadMessages || 0);
          badge.textContent = String(unread);
          badge.hidden = unread === 0;
        }
        if (notifBadge) {
          const unread = Number(data.unreadNotifications || 0);
          notifBadge.textContent = String(unread);
          notifBadge.hidden = unread === 0;
        }
        if (data.activeJobs != null) {
          if (jobsBadge) jobsBadge.textContent = String(data.activeJobs);
          if (jobsChip) jobsChip.textContent = data.activeJobs + " active";
        }
      } catch (_) {
        /* keep the numbers the page was rendered with */
      }
    }

    // Fires on the first connect and after every reconnect, so a provider who
    // missed events while offline still sees correct badges.
    socket.on("connect", syncCounts);

    /* ------------------------------------------------ message previews */
    socket.on("conversation:updated", (payload) => {
      if (!payload) return;
      const fromMe = Number(payload.senderId) === me;

      if (badge && !fromMe) {
        const next = (Number.parseInt(badge.textContent, 10) || 0) + 1;
        badge.textContent = String(next);
        badge.hidden = false;
      }

      const link = document.querySelector(
        '.msg-item[href="/messages/' + Number(payload.conversationId) + '"]'
      );
      if (!link) return;

      const text = link.querySelector(".msg-item__text");
      if (text) {
        const body = String(payload.body || "").replace(/\s+/g, " ").trim();
        text.textContent = (fromMe ? "You: " : "") + body;
      }

      const time = link.querySelector(".msg-item__time");
      if (time) time.textContent = "now";

      if (!fromMe) {
        link.classList.add("msg-item--unread");
        const count = link.querySelector(".msg-item__unread");
        if (count) {
          const n = (Number.parseInt(count.textContent, 10) || 0) + 1;
          count.textContent = n > 9 ? "9+" : String(n);
        }
      }
    });

    /* ------------------------------------------------------- read receipts */
    socket.on("conversation:read", (payload) => {
      if (!payload) return;
      // When *I* read a thread, its preview is no longer unread. Recompute the
      // global badge from the server instead of guessing.
      if (Number(payload.readerId) === me) {
        const link = document.querySelector(
          '.msg-item[href="/messages/' + Number(payload.conversationId) + '"]'
        );
        if (link) {
          link.classList.remove("msg-item--unread");
          const count = link.querySelector(".msg-item__unread");
          if (count) count.remove();
        }
        syncCounts();
      } else {
        // The other party read the thread → show a "Seen" marker in the
        // conversation view (chat.js owns the DOM there).
        LP.events.emit("conversation:read", payload);
      }
    });

    /* ------------------------------------------------------ provider leads */
    if (page === "provider") {
      socket.on("job:new", (payload) => {
        if (!payload || !payload.html) return;
        const feed = LP.$("#lead-feed");
        if (!feed) return;

        // Ignore duplicates (the same job can be pushed after a reconnect).
        if (feed.querySelector('.lead-card[data-job-id="' + Number(payload.jobId) + '"]')) {
          return;
        }

        feed.insertAdjacentHTML("afterbegin", payload.html);
        feed.hidden = false;

        const empty = LP.$("#leads-empty");
        if (empty) empty.hidden = true;

        // Re-apply the current category filter to the new card.
        const filter = activeFilter();
        LP.$$(".lead-card", feed).forEach((card) => {
          card.hidden = filter !== "all" && card.dataset.type !== filter;
        });
        refreshLeads();

        LP.toast("New job posted nearby — it’s in your feed.", { type: "success" });
      });

      socket.on("job:taken", (payload) => {
        if (!payload) return;
        const card = document.querySelector(
          '.lead-card[data-job-id="' + Number(payload.jobId) + '"]'
        );
        if (!card) return;
        // Someone else accepted it — it must disappear for every other provider.
        removeLead(card, "A job you were viewing was just accepted by another pro.");
      });
    }

    /* -------------------------------------------- job status, both roles */
    socket.on("job:updated", (payload) => {
      if (!payload) return;
      if (page === "provider") updateProviderSchedule(payload);
      if (page === "customer") updateCustomerTracker(payload);
    });

    // On load, fetch active booking status from backend for customer dashboard
    if (page === "customer") {
      fetchActiveBookingStatus();
    }

    async function fetchActiveBookingStatus() {
      try {
        const res = await fetch("/api/customer/active-booking", {
          method: "GET",
          headers: { "Accept": "application/json" },
          credentials: "same-origin",
        });
        if (!res.ok) return;
        const data = await res.json();
        const booking = data.activeBooking || data.booking || data.job;
        if (!booking) return;
        updateCustomerTrackerFromBooking(booking);
      } catch (e) {
        // ignore
      }
    }

    function updateCustomerTrackerFromBooking(booking) {
      const banner = LP.$("[data-active-job]");
      if (!banner) return;
      const bannerJobId = Number(banner.dataset.jobId || 0);
      const bId = booking.id || booking.job_id || booking.jobId;
      if (bannerJobId && bId && Number(bannerJobId) !== Number(bId)) {
        // Still update if banner exists
      }

      const status = booking.status || booking.job_status;
      const STEP = { pending: 0, accepted: 2, assigned: 2, in_progress: 3, completed: 4 };
      let step = STEP[status];
      if (step == null) return;

      LP.$$(".tracker__step", banner).forEach((el, i) => {
        el.classList.toggle("is-done", i < step);
        el.classList.toggle("is-current", i === step);
      });
    }

    function updateProviderSchedule(payload) {
      const item = scheduleItem(payload.jobId);
      if (!item) return;

      if (payload.status) {
        const pillClass =
          payload.status === "completed"
            ? "pill pill--completed"
            : payload.status === "in_progress"
              ? "pill pill--info"
              : "pill pill--confirmed";
        setSchedulePill(item, payload.statusLabel || payload.status, pillClass);
        item.classList.toggle("is-done", payload.status === "completed");
      }
      if (payload.milestone) {
        setMilestoneChip(item, payload.milestoneLabel || payload.milestone);
      }
    }

    function updateCustomerTracker(payload) {
      const banner = LP.$("[data-active-job]");
      if (!banner) return;

      const bannerJobId = Number(banner.dataset.jobId || 0);
      if (!bannerJobId || Number(payload.jobId) !== bannerJobId) return;

      // 0 Request Accepted · 1 Pro Assigned · 2 En Route · 3 Job Complete
      const STEP = { pending: 0, accepted: 2, assigned: 2, in_progress: 3, completed: 4 };
      let step = STEP[payload.status];
      if (payload.milestone === "on_the_way" && (step == null || step < 2)) step = 2;
      if (payload.milestone === "arrived" && (step == null || step < 3)) step = 3;
      if (step == null) return;

      LP.$$(".tracker__step", banner).forEach((el, i) => {
        el.classList.toggle("is-done", i < step);
        el.classList.toggle("is-current", i === step);
      });

      const eta = LP.$(".eta-chip", banner);
      if (eta) {
        if (payload.milestone === "on_the_way") eta.textContent = "Your pro is on the way";
        else if (payload.milestone === "arrived") eta.textContent = "Your pro has arrived";
        else if (payload.status === "in_progress") eta.textContent = "Work in progress";
        else if (payload.status === "completed") eta.textContent = "Job complete";
      }

      if (payload.status === "completed") {
        const live = LP.$(".status-live", banner);
        if (live) {
          live.textContent = "";
          const dot = document.createElement("span");
          dot.className = "status-live__dot";
          dot.setAttribute("aria-hidden", "true");
          live.append(dot, "Completed");
        }
      }

      LP.toast(
        payload.milestoneLabel || payload.statusLabel
          ? "Job update: " + (payload.milestoneLabel || payload.statusLabel)
          : "Job updated.",
        { type: "success" }
      );
    }
  })();
})();
