/**
 * LocalPros · search.js
 * Location-first search bar: category autocomplete (ARIA combobox),
 * dynamic filtering, category-card shortcuts and simulated search runs.
 */
(function () {
  "use strict";

  const LP = window.LP;
  if (!LP) return;

  const CATEGORIES = [
    { name: "Plumbing", pro: "plumber", count: 128 },
    { name: "Electrical", pro: "electrician", count: 96 },
    { name: "Cleaning", pro: "home cleaner", count: 154 },
    { name: "Appliance Repair", pro: "appliance technician", count: 73 },
    { name: "Carpentry", pro: "carpenter", count: 61 },
    { name: "Painting", pro: "painter", count: 48 },
    { name: "AC Repair", pro: "AC technician", count: 39 },
    { name: "Locksmith", pro: "locksmith", count: 27 },
    { name: "Pest Control", pro: "pest control specialist", count: 34 },
    { name: "Gardening", pro: "gardener", count: 22 },
  ];

  const form = LP.$("#search");
  const input = LP.$("#category-input");
  const listbox = LP.$("#category-listbox");
  const addressInput = LP.$("#address-input");

  if (!form || !input || !listbox) return;

  let activeIndex = -1;
  let currentMatches = [];

  /* --------------------------------------------------- suggestion list */
  const renderSuggestions = (query) => {
    const q = query.trim().toLowerCase();

    currentMatches = !q
      ? CATEGORIES.slice(0, 6)
      : CATEGORIES.filter(
          (c) => c.name.toLowerCase().includes(q) || c.pro.includes(q)
        ).slice(0, 7);

    listbox.innerHTML = "";

    if (!currentMatches.length) {
      const li = document.createElement("li");
      li.className = "suggestions__empty";
      li.setAttribute("role", "presentation");
      li.textContent = `No match for “${query}” — press Enter to search anyway`;
      listbox.appendChild(li);
      closeSuggestions();
      return;
    }

    currentMatches.forEach((cat, i) => {
      const li = document.createElement("li");
      li.setAttribute("role", "presentation");

      const btn = document.createElement("button");
      btn.type = "button";
      btn.id = `suggestion-${i}`;
      btn.type = "button";
      btn.className = "suggestions__item";
      btn.setAttribute("role", "option");
      btn.setAttribute("aria-selected", "false");
      btn.dataset.name = cat.name;
      btn.innerHTML =
        `<span>${highlight(cat.name, q)}</span>` +
        (LP.demoMode
          ? `<span class="suggestions__count">${cat.count} pros</span>`
          : "");

      li.appendChild(btn);
      listbox.appendChild(li);
    });

    listbox.hidden = false;
    input.setAttribute("aria-expanded", "true");
    setActive(-1);
  };

  const highlight = (name, q) => {
    if (!q) return escapeHtml(name);
    const idx = name.toLowerCase().indexOf(q);
    if (idx < 0) return escapeHtml(name);
    return (
      escapeHtml(name.slice(0, idx)) +
      "<strong>" +
      escapeHtml(name.slice(idx, idx + q.length)) +
      "</strong>" +
      escapeHtml(name.slice(idx + q.length))
    );
  };

  const escapeHtml = (str) =>
    str.replace(/[&<>"']/g, (ch) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])
    );

  const closeSuggestions = () => {
    listbox.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    activeIndex = -1;
  };

  const setActive = (index) => {
    const options = LP.$$(".suggestions__item", listbox);
    if (!options.length) return;
    activeIndex = (index + options.length) % options.length;

    options.forEach((opt, i) => {
      const on = i === activeIndex;
      opt.classList.toggle("is-active", on);
      opt.setAttribute("aria-selected", String(on));
      if (on) {
        input.setAttribute("aria-activedescendant", opt.id || `suggestion-${i}`);
        opt.scrollIntoView({ block: "nearest" });
      }
    });
  };

  const chooseCategory = (name) => {
    input.value = name;
    closeSuggestions();
    LP.runSearch({ category: name, source: "autocomplete" });
  };

  /* ------------------------------------------------------- input events */
  input.addEventListener("input", () => renderSuggestions(input.value));

  input.addEventListener("focus", () => renderSuggestions(input.value));

  input.addEventListener("keydown", (e) => {
    if (listbox.hidden && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      renderSuggestions(input.value);
      e.preventDefault();
      return;
    }
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setActive(activeIndex + 1);
        break;
      case "ArrowUp":
        e.preventDefault();
        setActive(activeIndex - 1);
        break;
      case "Enter":
        if (activeIndex >= 0 && currentMatches[activeIndex]) {
          e.preventDefault();
          chooseCategory(currentMatches[activeIndex].name);
        }
        break;
      case "Escape":
        closeSuggestions();
        break;
      case "Tab":
        closeSuggestions();
        break;
      default:
        break;
    }
  });

  listbox.addEventListener("click", (e) => {
    const opt = e.target.closest(".suggestions__item");
    if (opt) chooseCategory(opt.dataset.name);
  });

  document.addEventListener("click", (e) => {
    if (!e.target.closest(".search-field--category")) closeSuggestions();
  });

  /* ------------------------------------------------------- form submit */
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    closeSuggestions();
    const typed = input.value.trim();

    // An explicitly empty field means "no category" — drop the cached one
    // so runSearch() shows the pick-a-service hint instead of a stale result.
    if (!typed) LP.state.category = "";

    // Sync whatever address is in the box into shared state.
    const addr = (addressInput && addressInput.value.trim()) || "";
    if (addr) {
      const [area, city] = addr.split(",").map((s) => s.trim());
      LP.state.location = { area: area || addr, city: city || "Nigeria" };
    }

    // Real backend search first (with simulated fallback); the status line and
    // the "N pros found" toast are handled inside LP.runSearch.
    LP.runSearch({ category: typed, source: "form" });
  });

  /* -------------------------------------------- category cards shortcut */
  LP.$$(".category-card").forEach((card) => {
    card.addEventListener("click", () => {
      const name = card.dataset.category;
      LP.$$(".category-card").forEach((c) => c.classList.remove("is-selected"));
      card.classList.add("is-selected");
      input.value = name;
      closeSuggestions();
      LP.scrollTo(form);
      // Small delay so the scroll feels connected to the result appearing.
      setTimeout(() => LP.runSearch({ category: name, source: "card" }), 320);
    });
  });

  /* --------------------------------------- footer "near me" shortcuts */
  LP.$$("[data-category-link]").forEach((link) => {
    link.addEventListener("click", (e) => {
      const name = link.dataset.categoryLink;
      input.value = name;
      LP.$$(".category-card").forEach((c) =>
        c.classList.toggle("is-selected", c.dataset.category === name)
      );
      closeSuggestions();
      setTimeout(() => LP.runSearch({ category: name, source: "footer" }), 320);
    });
  });

  /* --------------------------- react to category chosen elsewhere/cards */
  LP.events.on("search:run", ({ category }) => {
    const selected = (category || "").toLowerCase();
    LP.$$(".category-card").forEach((c) => {
      c.classList.toggle("is-selected", c.dataset.category.toLowerCase() === selected);
    });
  });
})();
