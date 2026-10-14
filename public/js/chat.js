/**
 * LocalPros · chat.js
 * In-app messenger for the /messages/:bookingId route (messages.html).
 *
 * Modules:
 *   1. Helpers + route resolution (booking id from path / query)
 *   2. Seed data (conversations, messages, map + photo placeholders)
 *   3. Header rendering (peer, booking snapshot, call + modal context)
 *   4. Sidebar rendering (active conversations, previews, unread badges)
 *   5. Thread rendering (date dividers, system cards, bubbles, receipts)
 *   6. Send pipeline (append + autoscroll, delivery ticks, simulated reply)
 *   7. Composer (auto-grow, quick replies, image preview drawer)
 *   8. Overlays (modal controller, dropdown, lightbox) + booking actions
 *   9. Responsive view toggle (list ⇄ thread) + boot
 *
 * Depends on core.js (window.LP — $, $$, toast, mediaQuery, scrollBehavior).
 */
(function () {
  "use strict";

  const LP = window.LP;
  if (!LP) return;

  /* ==================================================================
     1. HELPERS + DOM REFS
     ================================================================== */
  const body = document.body;
  const feed = LP.$("#feed");
  const convoList = LP.$("#convo-list");
  const input = LP.$("#composer-input");
  const form = LP.$("#composer-form");
  const sendBtn = LP.$("#send-btn");
  const fileInput = LP.$("#file-input");
  const attachDrawer = LP.$("#attach-drawer");
  const attachList = LP.$("#attach-list");
  const jumpBtn = LP.$("#jump-btn");

  /** Escape untrusted strings before they hit innerHTML. */
  const esc = (value) =>
    String(value == null ? "" : value).replace(
      /[&<>"']/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
    );

  /** "2:41 PM" — current wall-clock time, same format as the seeded thread. */
  const clock = (d = new Date()) =>
    d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

  /** "Today, Oct 7" — the divider label used for brand-new messages. */
  const todayLabel = () =>
    `Today, ${new Date().toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;

  const isMobile = () => LP.mediaQuery("(max-width: 991.98px)").matches;

  /** Typing/reply timers — cancelled whenever the user switches or sends. */
  let replyTimers = [];
  const laterReply = (fn, ms) => replyTimers.push(setTimeout(fn, ms));
  const stopTransient = () => {
    replyTimers.forEach(clearTimeout);
    replyTimers = [];
    removeTyping();
  };

  /* ==================================================================
     2. SEED DATA
     ================================================================== */

  /** Inline SVG → data URI (works offline / over file://, no external assets). */
  const photoSvg = (inner) =>
    "data:image/svg+xml;utf8," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" width="400" height="300">${inner}</svg>`
    );

  const PHOTO_LEAK = photoSvg(`
    <defs><linearGradient id="a" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#334155"/><stop offset="1" stop-color="#0f172a"/>
    </linearGradient></defs>
    <rect width="400" height="300" fill="url(#a)"/>
    <rect x="26" y="34" width="348" height="232" rx="12" fill="#1e293b" stroke="#475569" stroke-width="3"/>
    <rect x="168" y="34" width="36" height="122" rx="17" fill="#94a3b8"/>
    <rect x="118" y="138" width="152" height="30" rx="15" fill="#cbd5e1"/>
    <ellipse cx="196" cy="184" rx="27" ry="12" fill="#64748b"/>
    <circle cx="196" cy="214" r="9" fill="#38bdf8"/>
    <circle cx="196" cy="246" r="6.5" fill="#38bdf8" opacity=".85"/>
    <rect x="146" y="256" width="100" height="9" rx="4.5" fill="#0ea5e9" opacity=".6"/>
    <text x="42" y="66" fill="#e2e8f0" font-family="Inter, Arial, sans-serif" font-size="17" font-weight="700">Under-sink leak</text>
  `);

  const PHOTO_CLEAN = photoSvg(`
    <defs><linearGradient id="b" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#f1f5f9"/><stop offset="1" stop-color="#cbd5e1"/>
    </linearGradient></defs>
    <rect width="400" height="300" fill="url(#b)"/>
    <rect x="0" y="186" width="400" height="114" fill="#e2e8f0"/>
    <rect x="34" y="126" width="332" height="62" rx="8" fill="#94a3b8"/>
    <rect x="34" y="186" width="332" height="16" fill="#64748b"/>
    <rect x="64" y="52" width="92" height="74" rx="6" fill="#bae6fd" stroke="#64748b" stroke-width="4"/>
    <path d="M110 52v74M64 89h92" stroke="#64748b" stroke-width="4"/>
    <rect x="236" y="86" width="26" height="40" rx="7" fill="#34d399"/>
    <rect x="272" y="72" width="26" height="54" rx="7" fill="#60a5fa"/>
    <path d="M330 44l5 11 11 5-11 5-5 11-5-11-11-5 11-5 5-11Z" fill="#fbbf24"/>
    <text x="34" y="248" fill="#334155" font-family="Inter, Arial, sans-serif" font-size="17" font-weight="700">Kitchen — after clean</text>
  `);

  /** Compact map snippet used inside shared-location bubbles. */
  const MAP_SVG = `
    <svg viewBox="0 0 320 130" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Map snippet with the shared arrival pin">
      <rect width="320" height="130" fill="#e8eef7"/>
      <g fill="#f8fafc" stroke="#e2e8f0" stroke-width="1.5">
        <rect x="10" y="10" width="90" height="44" rx="6"/>
        <rect x="120" y="10" width="110" height="44" rx="6"/>
        <rect x="250" y="10" width="60" height="44" rx="6"/>
        <rect x="10" y="78" width="90" height="42" rx="6"/>
        <rect x="120" y="78" width="110" height="42" rx="6"/>
        <rect x="250" y="78" width="60" height="42" rx="6" fill="#dcf5e7"/>
      </g>
      <g stroke="#ffffff" stroke-width="12" stroke-linecap="round">
        <path d="M0 65H320"/><path d="M112 0V130"/><path d="M242 0V130"/>
      </g>
      <path d="M40 110 L112 110 L112 65 L242 65 L242 40 L285 40" fill="none"
            stroke="#2563eb" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="40" cy="110" r="6" fill="#2563eb" stroke="#ffffff" stroke-width="3"/>
      <path d="M285 18c-7.5 0-13.5 5.7-13.5 13 0 9.4 13.5 21.5 13.5 21.5S298.5 40.4 298.5 31c0-7.3-6-13-13.5-13Z" fill="#dc2626"/>
      <circle cx="285" cy="31" r="4.6" fill="#ffffff"/>
    </svg>`;

  const STATUS_CLASS = {
    PENDING: "pill--pending",
    EN_ROUTE: "pill--route",
    IN_PROGRESS: "pill--progress",
    COMPLETED: "pill--done",
    CANCELED: "pill--canceled",
  };

  /** Rotating replies so the thread feels live after you send. */
  const REPLIES = [
    "Understood — thanks for the quick reply.",
    "Perfect, I'm at the door now.",
    "Got it. Give me a minute to check it properly.",
    "Alright — I'll send a photo once I open the panel.",
  ];

  /** Active booking conversations (recent booking interactions only). */
  const CONVOS = [
    {
      bookingId: "JOB-8021",
      name: "Ahmed Bello",
      initials: "AB",
      role: "Master Plumber",
      tone: "blue",
      phone: "+2348034451120",
      online: true,
      presence: "Online",
      service: "Leaking Sink Repair",
      status: "EN_ROUTE",
      scheduled: "Today, 2:30 PM",
      address: "12 Adetokunbo Ademola Cres., Wuse Zone 2",
      arrival: "Today by 2:30 PM",
      notes: "Blue fence on the corner — gate code 4471",
      eta: "ETA 12 mins",
      unread: 2,
      replyCursor: 0,
      messages: [
        { from: "system", kind: "system", day: "Yesterday, Oct 6", time: "4:12 PM",
          text: "Ada booked Leaking Sink Repair — payment is held in escrow until the job is complete." },
        { from: "me", kind: "text", day: "Yesterday, Oct 6", time: "4:14 PM", state: "read",
          text: "Hi Ahmed, there's a steady drip under the kitchen sink. Can you take a look today?" },
        { from: "me", kind: "image", day: "Yesterday, Oct 6", time: "4:15 PM", state: "read",
          src: PHOTO_LEAK, caption: "Photo of the leak" },
        { from: "them", kind: "text", day: "Yesterday, Oct 6", time: "6:02 PM",
          text: "Thanks for the photo. I'll bring a replacement trap and the sealant — that should stop it for good." },
        { from: "system", kind: "system", day: "Today, Oct 7", time: "1:58 PM",
          text: "Provider Ahmed marked status as EN_ROUTE (ETA 12 mins)." },
        { from: "them", kind: "text", day: "Today, Oct 7", time: "2:00 PM",
          text: "Good afternoon Ada — I'm about 12 minutes away from you now." },
        { from: "them", kind: "location", day: "Today, Oct 7", time: "2:01 PM" },
        { from: "me", kind: "text", day: "Today, Oct 7", time: "2:03 PM", state: "read",
          text: "Yes, that's the one. Unit 4B — come straight up to the kitchen." },
        { from: "them", kind: "text", day: "Today, Oct 7", time: "2:04 PM",
          text: "At the door now." },
        { from: "them", kind: "text", day: "Today, Oct 7", time: "2:05 PM",
          text: "Should I remove the cabinet access panel before you come down?" },
      ],
    },
    {
      bookingId: "JOB-7994",
      name: "Chika Eze",
      initials: "CE",
      role: "Certified Electrician",
      tone: "indigo",
      phone: "+2348061120944",
      online: false,
      presence: "Last seen 1h ago",
      service: "Ceiling Fan Installation",
      status: "IN_PROGRESS",
      scheduled: "Today, 10:00 AM",
      address: "5 Sani Abacha Rd, GRA, Wuse Zone 2",
      arrival: "Arrived 9:52 AM",
      notes: "Gate man opens for marked vendor vehicles",
      eta: "On site",
      unread: 0,
      replyCursor: 0,
      messages: [
        { from: "system", kind: "system", day: "Yesterday, Oct 6", time: "5:40 PM",
          text: "Booking confirmed for Ceiling Fan Installation — today at 10:00 AM." },
        { from: "me", kind: "text", day: "Yesterday, Oct 6", time: "5:44 PM", state: "read",
          text: "Morning Chika — the fan wobbles on high speed and makes a ticking noise." },
        { from: "them", kind: "text", day: "Today, Oct 7", time: "9:52 AM",
          text: "Morning! I'm on site. The bracket looks loose, so I'll re-mount it into the beam." },
        { from: "system", kind: "system", day: "Today, Oct 7", time: "10:04 AM",
          text: "Provider Chika marked status as IN_PROGRESS." },
        { from: "them", kind: "text", day: "Today, Oct 7", time: "10:06 AM",
          text: "Bracket replaced — testing the balance now, then I'll tidy up." },
      ],
    },
    {
      bookingId: "JOB-7961",
      name: "Bisi Ade",
      initials: "BA",
      role: "Home Cleaning Specialist",
      tone: "green",
      phone: "+2348177603311",
      online: false,
      presence: "Last seen yesterday",
      service: "Deep Clean (2-bed)",
      status: "COMPLETED",
      scheduled: "28 Sep 2026, 9:00 AM",
      address: "7 Danumdi Street, Jabi, Abuja",
      arrival: "Completed 12:40 PM",
      notes: "Service entrance at the rear of the block",
      eta: "Job complete",
      unread: 0,
      replyCursor: 0,
      messages: [
        { from: "system", kind: "system", day: "28 Sep 2026", time: "12:40 PM",
          text: "Provider Bisi marked status as COMPLETED — payment released from escrow." },
        { from: "me", kind: "text", day: "28 Sep 2026", time: "12:44 PM", state: "read",
          text: "Everything looks spotless — thank you!" },
        { from: "them", kind: "text", day: "28 Sep 2026", time: "12:45 PM",
          text: "So glad you're happy! Spare keys are with the gate man as agreed." },
        { from: "them", kind: "image", day: "28 Sep 2026", time: "12:46 PM",
          src: PHOTO_CLEAN, caption: "Kitchen after clean" },
        { from: "me", kind: "text", day: "28 Sep 2026", time: "12:50 PM", state: "read",
          text: "Perfect — left you a 5-star review." },
      ],
    },
  ];

  /* ==================================================================
     3. ROUTE — resolve /messages/:bookingId for static hosting
     ================================================================== */

  /**
   * Booking id carried by the URL, or null when the page was opened plainly.
   * Supported shapes: /messages/JOB-8021 · messages.html?booking=JOB-8021
   */
  function resolveBookingId() {
    const pathMatch = location.pathname.match(/\/messages\/([^/?#]+)/i);
    if (pathMatch) return decodeURIComponent(pathMatch[1]);
    const params = new URLSearchParams(location.search);
    return params.get("booking") || params.get("id");
  }

  const findConvo = (id) =>
    CONVOS.find((c) => c.bookingId.toLowerCase() === String(id || "").toLowerCase()) || null;

  /* ==================================================================
     4. STATE
     ================================================================== */
  let activeId = null;
  let lastRenderedDay = null; // tracks the last date divider in the feed
  let typingNode = null;
  let pending = [];           // attachments waiting in the preview drawer
  let attachSeq = 0;

  const active = () => findConvo(activeId) || CONVOS[0];

  /* ==================================================================
     5. HEADER RENDERING
     ================================================================== */
  function renderHeader(convo) {
    const set = (id, value) => {
      const el = LP.$(id);
      if (el) el.textContent = value;
    };

    const avatar = LP.$("#peer-avatar");
    if (avatar) {
      avatar.className = `avatar avatar--${convo.tone} peer__avatar`;
      avatar.innerHTML = `${esc(convo.initials)}<span class="peer__dot${convo.online ? " is-online" : ""}" id="peer-dot"></span>`;
    }

    set("#peer-name", convo.name);
    set("#peer-role", convo.role);
    set("#peer-presence-text", convo.presence);
    const presenceDot = LP.$("#peer-presence .presence__dot");
    if (presenceDot) presenceDot.classList.toggle("is-online", convo.online);

    // Booking snapshot card
    set("#snap-title", convo.service);
    set("#snap-id", `#${convo.bookingId}`);
    set("#snap-time", convo.scheduled);
    const status = LP.$("#snap-status");
    if (status) {
      status.className = `pill ${STATUS_CLASS[convo.status] || "pill--pending"}`;
      status.textContent = convo.status;
    }

    // Call action (tel: link) + booking dropdown label
    const call = LP.$("#call-btn");
    if (call) {
      call.href = `tel:${convo.phone.replace(/[^\d+]/g, "")}`;
      call.setAttribute("aria-label", `Direct call to ${convo.name}`);
    }
    set("#menu-booking-id", `Booking #${convo.bookingId}`);

    // Location / live ETA modal content
    set("#location-title", convo.service);
    set("#loc-address", convo.address);
    set("#loc-arrival", convo.arrival);
    set("#loc-notes", convo.notes);
    set("#map-eta-chip", convo.eta);

    document.title = `${convo.name} · #${convo.bookingId} — LocalPros`;
  }

  /* ==================================================================
     6. SIDEBAR RENDERING
     ================================================================== */
  function previewText(convo) {
    const last = [...convo.messages].reverse().find((m) => m.from !== "system");
    if (!last) return "No messages yet";
    if (last.kind === "image") return `Photo${last.caption ? " · " + last.caption : ""}`;
    if (last.kind === "location") return "Shared a location pin";
    return last.text;
  }

  /** "2:05 PM" for today, otherwise the divider day ("Yesterday" / "28 Sep"). */
  function stampText(convo) {
    const last = convo.messages[convo.messages.length - 1];
    if (!last) return "";
    if (last.day.indexOf("Today") === 0) return last.time;
    return last.day.split(",")[0].replace(/\s\d{4}$/, "");
  }

  function renderConvoList() {
    convoList.innerHTML = CONVOS.map((c) => {
      const isActive = c.bookingId === activeId;
      return `
        <li>
          <button class="convo${isActive ? " is-active" : ""}${c.unread ? " has-unread" : ""}"
                  type="button" data-convo="${esc(c.bookingId)}"${isActive ? ' aria-current="true"' : ""}>
            <span class="avatar avatar--${c.tone}" aria-hidden="true">${esc(c.initials)}
              <span class="convo__presence${c.online ? " is-online" : ""}"></span>
            </span>
            <span class="convo__body">
              <span class="convo__top">
                <span class="convo__name">${esc(c.name)}</span>
                <span class="convo__time">${esc(stampText(c))}</span>
              </span>
              <span class="convo__job">${esc(c.service)} · ${esc(c.role)}</span>
              <span class="convo__bottom">
                <span class="convo__preview">${esc(previewText(c))}</span>
                ${c.unread ? `<span class="convo__unread">${c.unread}</span>` : ""}
              </span>
            </span>
          </button>
        </li>`;
    }).join("");

    const count = LP.$("#convos-count");
    if (count) count.textContent = String(CONVOS.length);
  }

  /* ==================================================================
     7. THREAD RENDERING
     ================================================================== */
  const daySepHtml = (day) => `<div class="day-sep"><span>${esc(day)}</span></div>`;

  function ticksHtml(msg) {
    if (msg.from !== "me") return "";
    const isRead = msg.state === "read";
    const glyph = msg.state === "sent" ? "✓" : "✓✓";
    const label = msg.state === "sent" ? "Sent" : isRead ? "Read" : "Delivered";
    return `<span class="msg__tick${isRead ? " is-read" : ""}" role="img" aria-label="${label}">${glyph}</span>`;
  }

  const metaHtml = (msg) =>
    `<div class="msg__meta"><span class="msg__time">${esc(msg.time)}</span>${ticksHtml(msg)}</div>`;

  function locationCardHtml(convo) {
    return `
      <div class="loc-card">
        <div class="loc-card__map">${MAP_SVG}<span class="loc-card__badge">${esc(convo.eta)}</span></div>
        <div class="loc-card__body">
          <span class="loc-card__label">Shared location</span>
          <span class="loc-card__addr">${esc(convo.address)}</span>
          <span class="loc-card__hint">${esc(convo.notes)}</span>
          <button class="loc-card__cta" type="button" data-open-modal="location-modal">View live ETA</button>
        </div>
      </div>`;
  }

  /**
   * Build the DOM string for one message.
   * @param {object} msg  message record
   * @param {object} convo active conversation (avatar + location context)
   * @param {boolean} ghost true when the next inbound message keeps the same
   *        run — hides the repeated avatar while preserving alignment.
   */
  function messageHtml(msg, convo, ghost) {
    if (msg.from === "system") {
      return `
        <div class="sys-card" role="status">
          <span class="sys-card__bolt" aria-hidden="true">⚡</span>
          <div>
            <strong>System:</strong> ${esc(msg.text)}
            <span class="sys-card__time">${esc(msg.day)} · ${esc(msg.time)}</span>
          </div>
        </div>`;
    }

    const out = msg.from === "me";
    const avatar = out
      ? ""
      : `<span class="avatar avatar--sm avatar--${convo.tone} msg__avatar${ghost ? " is-ghost" : ""}" aria-hidden="true">${esc(convo.initials)}</span>`;

    const media = msg.kind === "image" || msg.kind === "location";
    let content = "";

    if (msg.kind === "image") {
      content = `
        <span class="media-card">
          <button class="media-card__btn" type="button" data-lightbox="${esc(msg.src)}"
                  aria-label="Expand photo${msg.caption ? ": " + esc(msg.caption) : ""}">
            <img src="${esc(msg.src)}" alt="${esc(msg.caption || "Photo attachment")}" loading="lazy">
          </button>
        </span>
        ${msg.caption ? `<span class="msg__caption">${esc(msg.caption)}</span>` : ""}`;
    } else if (msg.kind === "location") {
      content = locationCardHtml(convo);
    } else {
      content = `<div class="msg__bubble"><p>${esc(msg.text)}</p></div>`;
    }

    return `
      <div class="msg ${out ? "msg--out" : "msg--in"}${media ? " msg--media" : ""}">
        ${avatar}
        <div class="msg__col">${content}${metaHtml(msg)}</div>
      </div>`;
  }

  function renderFeed(convo) {
    // Suppress announcements while the full history is painted, then re-arm.
    feed.setAttribute("aria-live", "off");

    let html = "";
    lastRenderedDay = null;
    convo.messages.forEach((msg, i) => {
      if (msg.day !== lastRenderedDay) {
        html += daySepHtml(msg.day);
        lastRenderedDay = msg.day;
      }
      const next = convo.messages[i + 1];
      const ghost = msg.from === "them" && !!next && next.from === "them" && next.day === msg.day;
      html += messageHtml(msg, convo, ghost);
    });
    feed.innerHTML = html;
    scrollToBottom(true);

    requestAnimationFrame(() => feed.setAttribute("aria-live", "polite"));
  }

  /* ---- autoscroll -------------------------------------------------- */
  function distanceFromBottom() {
    return feed.scrollHeight - feed.scrollTop - feed.clientHeight;
  }

  function scrollToBottom(instant) {
    feed.scrollTo({
      top: feed.scrollHeight,
      behavior: instant ? "auto" : LP.scrollBehavior(),
    });
    if (jumpBtn) jumpBtn.hidden = true;
  }

  /** Only yank the viewport when the reader is already near the bottom. */
  function scrollIfNearBottom() {
    if (distanceFromBottom() < 220) scrollToBottom(false);
  }

  if (jumpBtn) {
    jumpBtn.addEventListener("click", () => scrollToBottom(false));
    feed.addEventListener(
      "scroll",
      () => {
        jumpBtn.hidden = distanceFromBottom() < 160;
      },
      { passive: true }
    );
  }

  /* ---- append (used by every new message) -------------------------- */
  function appendMessage(convo, msg, { mine } = {}) {
    convo.messages.push(msg);

    let html = "";
    if (msg.day !== lastRenderedDay) {
      html += daySepHtml(msg.day);
      lastRenderedDay = msg.day;
    }
    html += messageHtml(msg, convo, false);
    feed.insertAdjacentHTML("beforeend", html);

    // Sent messages always jump to the bottom; inbound waits for the reader.
    mine ? scrollToBottom(false) : scrollIfNearBottom();
    return feed.lastElementChild;
  }

  /** Job milestone notice written straight into the feed. */
  function pushSystem(convo, text) {
    const msg = { from: "system", kind: "system", day: todayLabel(), time: clock(), text };
    if (convo.bookingId === activeId) appendMessage(convo, msg);
    else convo.messages.push(msg);
    renderConvoList();
  }

  /* ---- typing indicator ------------------------------------------- */
  function removeTyping() {
    if (typingNode && typingNode.parentNode) typingNode.remove();
    typingNode = null;
  }

  function showTyping(convo) {
    removeTyping();
    typingNode = document.createElement("div");
    typingNode.className = "msg msg--in msg--typing";
    typingNode.setAttribute("aria-label", `${convo.name} is typing`);
    typingNode.innerHTML = `
      <span class="avatar avatar--sm avatar--${convo.tone} msg__avatar" aria-hidden="true">${esc(convo.initials)}</span>
      <div class="msg__col"><div class="msg__bubble"><span></span><span></span><span></span></div></div>`;
    feed.appendChild(typingNode);
    scrollToBottom(false);
  }

  /* ==================================================================
     8. SEND PIPELINE
     ================================================================== */

  /**
   * sent ✓ → delivered ✓✓ → read ✓✓ (painted blue).
   * Deliberately untimed from the transient bucket: receipts keep running
   * even after the user sends another message or switches conversations.
   */
  function advanceReceipts(convo, msg, node) {
    const paint = (state) => {
      msg.state = state;
      if (convo.bookingId !== activeId || !node || !node.isConnected) return;
      const tick = LP.$(".msg__tick", node);
      if (!tick) return;
      tick.textContent = state === "sent" ? "✓" : "✓✓";
      tick.classList.toggle("is-read", state === "read");
      tick.setAttribute("aria-label", state === "sent" ? "Sent" : state === "read" ? "Read" : "Delivered");
    };
    setTimeout(() => paint("delivered"), 750);
    setTimeout(() => paint("read"), 1900);
  }

  /** Canned but plausible inbound reply + typing indicator (real-time feel). */
  function scheduleReply(convo) {
    if (!convo.online) return;
    const reply = REPLIES[convo.replyCursor++ % REPLIES.length];

    laterReply(() => {
      if (convo.bookingId !== activeId) return;
      showTyping(convo);
      laterReply(() => {
        if (convo.bookingId !== activeId) return;
        removeTyping();
        const msg = { from: "them", kind: "text", day: todayLabel(), time: clock(), text: reply };
        appendMessage(convo, msg);
        renderConvoList();
      }, 1700);
    }, 650);
  }

  function sendMessage() {
    const convo = active();
    const text = input.value.trim();
    const files = pending.slice();
    if (!text && !files.length) return;

    stopTransient(); // a queued reply never lands on top of your new message

    files.forEach((file) => {
      const msg = {
        from: "me", kind: "image", day: todayLabel(), time: clock(),
        state: "sent", src: file.url, caption: file.name,
      };
      advanceReceipts(convo, msg, appendMessage(convo, msg, { mine: true }));
    });

    if (text) {
      const msg = { from: "me", kind: "text", day: todayLabel(), time: clock(), state: "sent", text };
      advanceReceipts(convo, msg, appendMessage(convo, msg, { mine: true }));
    }

    // Keep the blob URLs alive — the thread still references them.
    clearAttachments(false);
    input.value = "";
    autosize();
    syncSendState();
    renderConvoList();
    scheduleReply(convo);
  }

  /* ==================================================================
     9. COMPOSER — auto-grow, quick replies, attachments
     ================================================================== */
  function autosize() {
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, 132)}px`;
  }

  function syncSendState() {
    sendBtn.disabled = !input.value.trim() && pending.length === 0;
  }

  input.addEventListener("input", () => {
    autosize();
    syncSendState();
  });

  // Enter sends · Shift + Enter inserts a newline
  input.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    if (typeof form.requestSubmit === "function") form.requestSubmit();
    else sendMessage();
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    sendMessage();
  });

  // Quick reply chips → populate the input instantly
  LP.$$("[data-quick]").forEach((chip) => {
    chip.addEventListener("click", () => {
      input.value = chip.textContent.trim();
      autosize();
      syncSendState();
      input.focus();
    });
  });

  /* ---- image attachment preview drawer ----------------------------- */
  function renderAttachDrawer() {
    attachList.innerHTML = pending
      .map(
        (p) => `
        <li class="attach-item">
          <img src="${esc(p.url)}" alt="${esc(p.name)}">
          <button class="attach-item__rm" type="button" data-rm="${p.id}"
                  aria-label="Remove ${esc(p.name)}">&times;</button>
        </li>`
      )
      .join("");
    attachDrawer.hidden = pending.length === 0;
  }

  /** @param {boolean} revoke false when the images were sent (thread still uses them). */
  function clearAttachments(revoke = true) {
    if (revoke) pending.forEach((p) => URL.revokeObjectURL(p.url));
    pending = [];
    renderAttachDrawer();
    syncSendState();
  }

  LP.$("#clip-btn").addEventListener("click", () => fileInput.click());

  fileInput.addEventListener("change", () => {
    Array.from(fileInput.files || []).forEach((file) => {
      if (!file.type.startsWith("image/")) return;
      pending.push({ id: ++attachSeq, name: file.name, url: URL.createObjectURL(file) });
    });
    fileInput.value = ""; // allow re-picking the same file
    renderAttachDrawer();
    syncSendState();
    input.focus();
  });

  attachList.addEventListener("click", (e) => {
    const rm = e.target.closest("[data-rm]");
    if (!rm) return;
    const id = Number(rm.dataset.rm);
    const item = pending.find((p) => p.id === id);
    if (item) URL.revokeObjectURL(item.url);
    pending = pending.filter((p) => p.id !== id);
    renderAttachDrawer();
    syncSendState();
  });

  LP.$("#attach-clear").addEventListener("click", () => clearAttachments());

  /* ==================================================================
     10. CONVERSATION SWITCHING + RESPONSIVE VIEW
     ================================================================== */
  function setView(view) {
    body.classList.toggle("is-list", view === "list");
    body.classList.toggle("is-thread", view === "thread");
  }

  function activate(id, view) {
    const convo = findConvo(id) || CONVOS[0];
    stopTransient();
    activeId = convo.bookingId;
    convo.unread = 0;
    renderHeader(convo);
    renderConvoList();
    renderFeed(convo);
    if (view) setView(view);
  }

  // Sidebar row → open that booking's thread (full-screen on mobile)
  convoList.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-convo]");
    if (!btn) return;
    activate(btn.dataset.convo, "thread");
  });

  // Back arrow: thread → list on mobile, dashboard elsewhere
  LP.$("[data-back]").addEventListener("click", () => {
    if (isMobile() && body.classList.contains("is-thread")) {
      setView("list");
      return;
    }
    if (history.length > 1) history.back();
    else location.href = "customer-dashboard.html";
  });

  /* ==================================================================
     11. OVERLAYS — modal controller, dropdown, lightbox, booking actions
     ================================================================== */
  const backdrop = LP.$("#lp-backdrop");
  let activeModal = null;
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
    body.classList.add("is-locked");

    const focusTarget =
      LP.$("[data-autofocus]", modal) ||
      LP.$('input:not([type="hidden"]), textarea, button:not([disabled]), a[href]', modal);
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
    body.classList.remove("is-locked");
    if (lastFocused && lastFocused.focus) lastFocused.focus({ preventScroll: true });
    lastFocused = null;
  }

  // Delegated so bubbles injected at runtime (location cards) work too
  document.addEventListener("click", (e) => {
    const opener = e.target.closest("[data-open-modal]");
    if (opener) {
      openModal(opener.dataset.openModal);
      return;
    }
    if (e.target.closest("[data-close-modal]")) closeModal();
  });
  if (backdrop) backdrop.addEventListener("click", closeModal);

  // Escape closes the top layer; Tab is trapped inside an open modal
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && activeModal) {
      closeModal();
      return;
    }
    if (e.key !== "Tab" || !activeModal) return;
    const items = LP.$$(
      'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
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

  /* ---- lightbox (click an image attachment → full-size preview) ---- */
  feed.addEventListener("click", (e) => {
    const trigger = e.target.closest("[data-lightbox]");
    if (!trigger) return;
    const img = LP.$("img", trigger);
    const col = trigger.closest(".msg__col");
    const caption = col ? LP.$(".msg__caption", col) : null;

    LP.$("#lightbox-img").src = trigger.dataset.lightbox;
    LP.$("#lightbox-caption").textContent =
      (caption && caption.textContent) || (img && img.alt) || "Photo attachment";
    openModal("lightbox-modal");
  });

  /* ---- booking options dropdown (manual toggle, no Bootstrap JS) --- */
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

  /* ---- cancel request / report dispute ----------------------------- */
  const ACTIONS = {
    cancel: {
      eyebrow: "Booking options",
      title: "Cancel this request?",
      text: (c) =>
        `Cancel #${c.bookingId} — ${c.service}? Your escrowed payment is released back to your card within 3–5 working days.`,
      confirm: "Cancel booking",
      dismiss: "Keep booking",
      needsReason: false,
      done: (c) => {
        c.status = "CANCELED";
        renderHeader(c);
        pushSystem(c, "The customer cancelled the request — escrow released to the original payment method.");
        LP.toast(`Booking #${c.bookingId} cancelled.`, { type: "success" });
      },
    },
    dispute: {
      eyebrow: "Report a dispute",
      title: "Report a dispute",
      text: (c) =>
        `Tell us what went wrong with ${c.service}. The LocalPros trust team reviews reports within 24 hours.`,
      confirm: "Submit dispute",
      dismiss: "Cancel",
      needsReason: true,
      done: (c) => {
        pushSystem(c, `A dispute was reported for #${c.bookingId} — the trust team has been notified.`);
        LP.toast("Dispute submitted — we'll email you within 24 hours.", { type: "success" });
      },
    },
  };

  let pendingAction = null;

  LP.$$("[data-booking-action]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const cfg = ACTIONS[btn.dataset.bookingAction];
      const convo = active();
      if (!cfg) return;
      pendingAction = btn.dataset.bookingAction;

      LP.$("#action-eyebrow").textContent = cfg.eyebrow;
      LP.$("#action-title").textContent = cfg.title;
      LP.$("#action-text").textContent = cfg.text(convo);
      LP.$("#action-confirm").textContent = cfg.confirm;
      LP.$("#action-dismiss").textContent = cfg.dismiss;

      const field = LP.$("#action-field");
      const reason = LP.$("#action-reason");
      field.hidden = !cfg.needsReason;
      reason.value = "";
      if (cfg.needsReason) reason.setAttribute("data-autofocus", "");
      else reason.removeAttribute("data-autofocus");

      openModal("action-modal");
    });
  });

  LP.$("#action-confirm").addEventListener("click", () => {
    const cfg = ACTIONS[pendingAction];
    const convo = active();
    if (!cfg) return;

    if (cfg.needsReason && !LP.$("#action-reason").value.trim()) {
      LP.toast("Add a short description first.", { type: "error" });
      LP.$("#action-reason").focus();
      return;
    }

    closeModal();
    cfg.done(convo);
    pendingAction = null;
  });

  /* ---- copy job address ------------------------------------------- */
  LP.$("#copy-address").addEventListener("click", async () => {
    const text = LP.$("#loc-address").textContent;
    try {
      await navigator.clipboard.writeText(text);
      LP.toast("Address copied to clipboard.", { type: "success" });
    } catch (_) {
      LP.toast(`Address: ${text}`);
    }
  });

  /* ==================================================================
     12. BOOT
     ================================================================== */
  const requested = resolveBookingId();

  if (requested && findConvo(requested)) {
    activate(requested, "thread"); // deep link: /messages/JOB-8021
  } else if (requested) {
    LP.toast(`No conversation found for #${requested} — showing your latest chat.`, { type: "error" });
    activate(CONVOS[0].bookingId, "thread");
  } else {
    // Opened plain (messages.html): land on the list on mobile, thread on desktop
    const convo = CONVOS[0];
    activeId = convo.bookingId;
    renderHeader(convo);
    renderConvoList();
    renderFeed(convo);
    setView(isMobile() ? "list" : "thread");
  }

  autosize();
  syncSendState();
})();
