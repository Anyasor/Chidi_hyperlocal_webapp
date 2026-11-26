/**
 * LocalPros · nav.js
 * Sticky header state, mobile navigation drawer, active-section highlighting.
 */
(function () {
  "use strict";

  const LP = window.LP;
  if (!LP) return;

  const header = LP.$("#site-header");
  const toggle = LP.$("#nav-toggle");
  const links = LP.$("#nav-links");
  const backdrop = LP.$("#nav-backdrop");

  /* ------------------------------------------------- saved location label
     index.html loads location.js, which owns the selector modal. The other
     public pages link the pill back home instead, so refresh the label here —
     it is the only thing those pages need to show. */
  const locationLabel = LP.$("#location-label");
  // Dashboard pages render the signed-in user's saved location server-side;
  // don't let a stale localStorage value overwrite it.
  const serverLocation = locationLabel && locationLabel.hasAttribute("data-location-locked");
  const savedLocation = LP.storage.get("lp.location", null);
  if (locationLabel && !serverLocation && savedLocation && savedLocation.area) {
    locationLabel.textContent = LP.fmtLocation(savedLocation);
  }

  /* ------------------------------------------------------ sticky shadow */
  if (header) {
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        header.classList.toggle("is-stuck", window.scrollY > 8);
        ticking = false;
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  }

  /* ----------------------------------------------------- mobile drawer */
  const setDrawer = (open) => {
    if (!toggle || !links) return;
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    links.classList.toggle("is-open", open);
    if (backdrop) backdrop.hidden = !open;
    // Dashboard pages can have their own sidebar/modal open at the same time;
    // only unlock the page when no other layer is still showing.
    const otherLayerOpen =
      !!document.querySelector(".sidebar.is-open, .modal.show");
    document.body.classList.toggle("is-locked", open || otherLayerOpen);
  };

  const isDesktop = () => LP.mediaQuery("(min-width: 900px)").matches;

  if (toggle && links) {
    toggle.addEventListener("click", () => {
      setDrawer(toggle.getAttribute("aria-expanded") !== "true");
    });

    if (backdrop) backdrop.addEventListener("click", () => setDrawer(false));

    // Close the drawer after navigating to an in-page section.
    links.addEventListener("click", (e) => {
      const link = e.target.closest("a[href^='#']");
      if (link) setDrawer(false);
    });

    // Escape closes the drawer; resize to desktop resets it.
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && toggle.getAttribute("aria-expanded") === "true") {
        setDrawer(false);
        toggle.focus();
      }
    });

    window.addEventListener("resize", () => {
      if (isDesktop()) setDrawer(false);
    });
  }

  /* ------------------------------------------- active section highlight
     Only pure in-page fragments qualify: the shared bar links to other files
     ("index.html#categories"), which document.querySelector() would reject. */
  const navAnchors = LP.$$(".nav-links__item");
  const sections = navAnchors
    .map((a) => {
      const id = a.getAttribute("href");
      return id && id.startsWith("#") && id.length > 1
        ? { anchor: a, el: document.querySelector(id) }
        : null;
    })
    .filter((s) => s && s.el);

  if (sections.length && "IntersectionObserver" in window) {
    const visible = new Map();
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => visible.set(entry.target, entry.intersectionRatio));
        let best = null;
        visible.forEach((ratio, el) => {
          if (ratio > 0 && (!best || ratio > visible.get(best))) best = el;
        });
        sections.forEach(({ anchor, el }) => {
          anchor.classList.toggle("is-active", el === best);
        });
      },
      { rootMargin: "-30% 0px -55% 0px", threshold: [0, 0.25, 0.5, 1] }
    );
    sections.forEach(({ el }) => io.observe(el));
  }

  /* --------------------------------------------------- account dropdown
     Toggles the navbar profile menu (partials/account-menu.ejs). Self-
     contained so it works on public pages that don't load dashboard.js. */
  LP.$$("[data-dropdown]").forEach((wrap) => {
    const trigger = LP.$("[data-dropdown-toggle]", wrap);
    const menu = LP.$(".dropdown-menu", wrap);
    if (!trigger || !menu) return;

    const setOpen = (open) => {
      menu.classList.toggle("show", open);
      trigger.setAttribute("aria-expanded", String(open));
    };

    setOpen(false);
    trigger.addEventListener("click", (e) => {
      e.stopPropagation();
      setOpen(!menu.classList.contains("show"));
    });
    // Never hide the menu while its logout form is being submitted.
    menu.addEventListener("click", (e) => {
      if (!e.target.closest("form")) setOpen(false);
    });
    document.addEventListener("click", (e) => {
      if (!wrap.contains(e.target)) setOpen(false);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") setOpen(false);
    });
  });

  /* --------------------------------------------------- smooth anchors */
  // Native CSS smooth scroll handles most cases; this covers links whose
  // target appears after content grows (and gives focus for a11y).
  document.addEventListener("click", (e) => {
    const link = e.target.closest('a[href^="#"]');
    if (!link) return;
    // Dashboard sidebar links are owned by dashboard.js (active state + spy).
    if (link.closest(".sidebar") || link.hasAttribute("data-nav")) return;
    const id = link.getAttribute("href");
    if (!id) return;
    // Placeholder links ("#") should never jump the page.
    if (id === "#") {
      e.preventDefault();
      return;
    }
    const target = document.querySelector(id);
    if (!target) return;
    e.preventDefault();
    LP.scrollTo(target);
    if (target.tabIndex < 0) target.tabIndex = -1;
    target.focus({ preventScroll: true });
    history.replaceState(null, "", id);
  });
})();
