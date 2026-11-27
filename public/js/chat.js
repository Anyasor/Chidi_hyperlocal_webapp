/**
 * LocalPros · chat.js
 * Server-rendered conversation page: composer send, live Socket.IO updates,
 * mobile list ⇄ thread toggle. No demo/mock data — everything comes from the
 * database (rendered server-side) or the API/socket.
 *
 * Depends on core.js (window.LP) and socket.io-client (/socket.io/socket.io.js).
 */
(function () {
  "use strict";

  const LP = window.LP;
  if (!LP) return;

  /* ==================================================================
     Server-rendered context
     ================================================================== */
  const CHAT = { conversationId: null, userId: null, otherPartyId: null, otherInitials: "—" };

  const dataEl = LP.$("#chat-data");
  if (dataEl) {
    try {
      Object.assign(CHAT, JSON.parse(dataEl.textContent || "{}"));
    } catch (error) {
      console.error("[chat] invalid chat-data JSON:", error);
    }
  }

  const body = document.body;
  const feed = LP.$("#feed");
  const jumpBtn = LP.$("#jump-btn");
  const form = LP.$("#composer-form");
  const input = LP.$("#composer-input");
  const sendBtn = LP.$("#send-btn");
  const statusEl = LP.$("#composer-status");

  /** Escape untrusted strings before they reach innerHTML. */
  const esc = (value) =>
    String(value == null ? "" : value).replace(
      /[&<>"']/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
    );

  const clock = (value) => {
    const d = value ? new Date(value) : new Date();
    return Number.isNaN(d.getTime())
      ? ""
      : d.toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit" });
  };

  const dayLabel = (value) => {
    const d = value ? new Date(value) : new Date();
    if (Number.isNaN(d.getTime())) return "";
    const today = new Date();
    const yesterday = new Date(Date.now() - 86400000);
    if (d.toDateString() === today.toDateString()) return "Today";
    if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
    return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  };

  const isMobile = () => LP.mediaQuery("(max-width: 991.98px)").matches;

  /* ==================================================================
     Feed scrolling
     ================================================================== */
  const distanceFromBottom = () =>
    feed ? feed.scrollHeight - feed.scrollTop - feed.clientHeight : 0;

  const scrollToBottom = (instant) => {
    if (!feed) return;
    feed.scrollTo({ top: feed.scrollHeight, behavior: instant ? "auto" : "smooth" });
    if (jumpBtn) jumpBtn.hidden = true;
  };

  const scrollIfNearBottom = () => {
    if (distanceFromBottom() < 220) scrollToBottom(false);
  };

  if (feed && jumpBtn) {
    jumpBtn.addEventListener("click", () => scrollToBottom(false));
    feed.addEventListener(
      "scroll",
      () => {
        jumpBtn.hidden = distanceFromBottom() < 160;
      },
      { passive: true }
    );
  }

  /* ==================================================================
     Composer
     ================================================================== */
  const autosize = () => {
    if (!input) return;
    input.style.height = "auto";
    input.style.height = Math.min(input.scrollHeight, 160) + "px";
  };

  const syncSendState = () => {
    if (sendBtn) sendBtn.disabled = !input || input.value.trim().length === 0;
  };

  if (input) {
    input.addEventListener("input", () => {
      autosize();
      syncSendState();
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        submitMessage();
      }
    });
  }

  LP.$$("[data-quick]").forEach((chip) => {
    chip.addEventListener("click", () => {
      if (!input) return;
      input.value = chip.dataset.quick || chip.textContent.trim();
      autosize();
      syncSendState();
      input.focus();
    });
  });

  let sending = false;

  async function submitMessage() {
    if (!input || sending || !CHAT.conversationId) return;
    const text = input.value.trim();
    if (!text) return;
    if (text.length > 5000) {
      if (statusEl) statusEl.textContent = "Message is too long (5000 characters max).";
      return;
    }

    sending = true;
    if (sendBtn) sendBtn.disabled = true;

    try {
      const res = await fetch(`/messages/${CHAT.conversationId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...LP.csrfHeader() },
        body: JSON.stringify({ body: text }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not send the message.");
      input.value = "";
      autosize();
      if (statusEl) statusEl.textContent = "";
      if (data.message) {
        appendMessage(data.message, { mine: true });
        scrollToBottom(false);
      }
    } catch (error) {
      if (statusEl) statusEl.textContent = error.message;
      LP.toast(error.message, { type: "error" });
    } finally {
      sending = false;
      syncSendState();
    }
  }

  if (form) {
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      submitMessage();
    });
  }

  /* ==================================================================
     Append + dedupe (reconnects must not duplicate)
     ================================================================== */
  const hasMessage = (id) =>
    Boolean(feed && id != null && feed.querySelector(`[data-message-id="${id}"]`));

  let lastDay = null;

  function appendMessage(msg, { mine } = {}) {
    if (!feed || !msg || hasMessage(msg.id)) return;

    // Accept both the socket payload (camelCase) and the POST response (snake_case).
    const created = msg.created_at || msg.createdAt;
    const day = dayLabel(created);
    if (day && day !== lastDay) {
      lastDay = day;
      feed.insertAdjacentHTML("beforeend", `<div class="day-sep"><span>${esc(day)}</span></div>`);
    }

    const avatar = mine
      ? ""
      : `<span class="avatar avatar--sm avatar--blue msg__avatar" aria-hidden="true">${esc(
          CHAT.otherInitials
        )}</span>`;

    feed.insertAdjacentHTML(
      "beforeend",
      `<div class="msg ${mine ? "msg--out" : "msg--in"}" data-message-id="${esc(msg.id)}">
         ${avatar}
         <div class="msg__col">
           <div class="msg__bubble"><p>${esc(msg.body)}</p></div>
           <div class="msg__meta"><span class="msg__time">${esc(clock(created))}</span></div>
         </div>
       </div>`
    );

    mine ? scrollToBottom(false) : scrollIfNearBottom();
  }

  /* ==================================================================
     Read receipts
     ================================================================== */
  let markReadTimer = null;

  /** POST /messages/:id/read — clears the other party's "unread" for this thread. */
  async function markConversationRead() {
    if (!CHAT.conversationId) return;
    try {
      await fetch(`/messages/${CHAT.conversationId}/read`, {
        method: "POST",
        credentials: "same-origin",
        headers: { Accept: "application/json", ...LP.csrfHeader() },
      });
    } catch (_) {
      /* best effort — the server also marks read when the page is rendered */
    }
  }

  /** Coalesce a burst of inbound messages into a single read request. */
  function scheduleMarkRead() {
    if (markReadTimer) return;
    markReadTimer = setTimeout(() => {
      markReadTimer = null;
      if (document.visibilityState === "visible") markConversationRead();
    }, 250);
  }

  /** Render a client-only "Seen" marker on the newest outgoing message. */
  function showSeenReceipt() {
    if (!feed) return;
    const outgoing = feed.querySelectorAll(".msg--out");
    const last = outgoing[outgoing.length - 1];
    if (!last) return;
    const meta = last.querySelector(".msg__meta");
    if (!meta) return;
    let seen = meta.querySelector(".msg__seen");
    if (!seen) {
      seen = document.createElement("span");
      seen.className = "msg__seen";
      meta.appendChild(seen);
    }
    seen.textContent = "Seen";
  }

  // A restored (bfcache) thread counts as read as soon as it is visible again.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") markConversationRead();
  });

  /* ==================================================================
     Mobile list ⇄ thread toggle
     ================================================================== */
  const back = LP.$("[data-back]");
  if (back) {
    back.addEventListener("click", () => {
      if (isMobile() && body && body.classList.contains("is-thread")) {
        body.classList.remove("is-thread");
        return;
      }
      if (history.length > 1) history.back();
      else location.href = "/customer/dashboard";
    });
  }

  /* ==================================================================
     Socket.IO — live updates
     ================================================================== */
  function connectSocket() {
    if (!window.io || !CHAT.conversationId) return;

    const socket = window.io({ withCredentials: true });

    socket.on("connect", () => {
      socket.emit("conversation:join", { conversationId: CHAT.conversationId });
      // Reconcile after a reconnect: anything that arrived while offline is read.
      markConversationRead();
    });

    socket.on("message:new", (payload) => {
      if (!payload) return;
      if (Number(payload.conversationId) !== Number(CHAT.conversationId)) return;
      const mine = Number(payload.senderId) === Number(CHAT.userId);
      appendMessage(payload, { mine });
      // The thread is open, so an inbound message is read as it arrives.
      if (!mine) scheduleMarkRead();
    });

    socket.on("conversation:read", (payload) => {
      if (!payload) return;
      if (Number(payload.conversationId) !== Number(CHAT.conversationId)) return;
      // The other party opened our thread → mark our last message "Seen".
      if (Number(payload.readerId) === Number(CHAT.otherPartyId)) showSeenReceipt();
    });
  }

  /* ==================================================================
     Boot
     ================================================================== */
  if (feed) {
    const seps = feed.querySelectorAll(".day-sep span");
    lastDay = seps.length ? seps[seps.length - 1].textContent : null;
    scrollToBottom(true);
  }
  autosize();
  syncSendState();
  connectSocket();
})();

/**
 * Dashboard split-screen chat (both provider + customer dashboards).
 * Bound to the reusable [data-wa-chat] partial. All state comes from data-*
 * attributes and /api/messages/:jobId — no inline script, no mock data.
 */
(function () {
  "use strict";

  const LP = window.LP;
  if (!LP) return;

  const root = LP.$("[data-wa-chat]");
  if (!root) return;

  const panel = LP.$("[data-wa-panel]", root);
  const feed = LP.$("[data-wa-feed]", root);
  const statusEl = LP.$("[data-wa-status]", root);
  const nameEl = LP.$("[data-wa-name]", root);
  const jobEl = LP.$("[data-wa-job]", root);
  const avatarEl = LP.$("[data-wa-avatar]", root);
  const linkEl = LP.$("[data-wa-link]", root);
  const form = LP.$("[data-wa-form]", root);
  const input = LP.$("[data-wa-input]", root);
  const sendBtn = LP.$("[data-wa-send]", root);
  const contacts = LP.$$("[data-wa-contact]", root);

  const currentUserId = Number(root.dataset.currentUserId || 0);
  const POLL_MS = 4000;

  let current = null;
  let pollTimer = null;
  let inFlight = false;
  let seenIds = new Set();

  const initialsOf = (name) =>
    String(name || "")
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((word) => word[0] || "")
      .join("")
      .toUpperCase() || "—";

  const clock = (value) => {
    const date = value ? new Date(value) : new Date();
    return Number.isNaN(date.getTime())
      ? ""
      : date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  };

  const setStatus = (text) => {
    if (statusEl) statusEl.textContent = text || "";
  };

  const setWaLink = (url) => {
    if (!linkEl) return;
    if (url) {
      linkEl.href = url;
      linkEl.hidden = false;
    } else {
      linkEl.href = "#";
      linkEl.hidden = true;
    }
  };

  const contactForCurrent = () =>
    contacts.find((el) => String(el.dataset.jobId) === String(current && current.jobId));

  const clearFeed = () => {
    if (!feed) return;
    while (feed.firstChild) feed.removeChild(feed.firstChild);
    seenIds = new Set();
  };

  const appendBubble = (msg) => {
    if (!feed || !msg || msg.id == null) return;
    const id = String(msg.id);
    if (seenIds.has(id)) return;
    seenIds.add(id);

    const mine = Number(msg.senderId) === Number(currentUserId);
    const row = document.createElement("div");
    row.className = "wa-chat__row " + (mine ? "is-out" : "is-in");
    row.setAttribute("data-message-id", id);

    const bubble = document.createElement("div");
    bubble.className =
      "wa-chat__bubble " + (mine ? "wa-chat__bubble--out" : "wa-chat__bubble--in");
    const text = document.createElement("p");
    text.textContent = msg.body == null ? "" : String(msg.body);
    bubble.appendChild(text);

    const time = document.createElement("time");
    time.className = "wa-chat__time";
    time.textContent = clock(msg.createdAt);

    row.appendChild(bubble);
    row.appendChild(time);
    feed.appendChild(row);
  };

  const renderMessages = (messages) => {
    clearFeed();
    (messages || []).forEach(appendBubble);
    if (feed) feed.scrollTop = feed.scrollHeight;
  };

  /** Keep the left-hand preview honest after a poll or a successful send. */
  const syncContactPreview = (messages) => {
    const contact = contactForCurrent();
    if (!contact || !Array.isArray(messages) || messages.length === 0) return;

    const last = messages[messages.length - 1];
    const mine = Number(last.senderId) === Number(currentUserId);
    const preview = (mine ? "You: " : "") + String(last.body == null ? "" : last.body);

    contact.dataset.preview = preview;
    const previewEl = LP.$(".wa-contact__preview", contact);
    if (previewEl) previewEl.textContent = preview;

    const timeEl = LP.$(".wa-contact__time", contact);
    if (timeEl) timeEl.textContent = clock(last.createdAt);

    const badge = LP.$(".wa-contact__badge", contact);
    if (badge) badge.remove();
    contact.dataset.unread = "0";
  };

  async function loadThread(options = {}) {
    if (!current || inFlight) return;
    if (!current.jobId) {
      stopPolling();
      setStatus("This conversation is not available yet.");
      return;
    }

    inFlight = true;
    if (!options.silent) setStatus("Loading messages…");

    try {
      const res = await fetch("/api/messages/" + encodeURIComponent(current.jobId), {
        credentials: "same-origin",
        headers: { Accept: "application/json" },
      });
      if (res.status === 401) {
        window.location.href = "/login";
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not load messages.");

      renderMessages(data.messages);
      if (data.peer) {
        const peerName = data.peer.name || current.peerName || "Conversation";
        if (nameEl) nameEl.textContent = peerName;
        if (avatarEl) avatarEl.textContent = initialsOf(peerName);
        setWaLink(data.peer.waUrl || current.waUrl);
        current.waUrl = data.peer.waUrl || current.waUrl;
      }
      if (data.job && jobEl) jobEl.textContent = data.job.title || current.jobTitle || "";

      syncContactPreview(data.messages);
      setStatus("");
    } catch (error) {
      setStatus(error.message || "Could not load messages.");
    } finally {
      inFlight = false;
    }
  }

  function stopPolling() {
    if (pollTimer) {
      window.clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  function startPolling() {
    stopPolling();
    pollTimer = window.setInterval(() => {
      if (document.visibilityState === "visible") loadThread({ silent: true });
    }, POLL_MS);
  }

  function activateContact(contact) {
    if (!contact) return;
    stopPolling();

    if (input) input.disabled = false;
    if (sendBtn) sendBtn.disabled = false;

    contacts.forEach((el) => {
      const active = el === contact;
      el.classList.toggle("is-active", active);
      el.setAttribute("aria-pressed", active ? "true" : "false");
    });

    current = {
      jobId: contact.dataset.jobId || "",
      conversationId: contact.dataset.conversationId || "",
      peerId: contact.dataset.peerId || "",
      peerName: contact.dataset.peerName || "Conversation",
      waUrl: contact.dataset.waUrl || "",
      jobTitle: contact.dataset.jobTitle || "",
    };

    if (panel) panel.hidden = false;
    if (nameEl) nameEl.textContent = current.peerName;
    if (avatarEl) avatarEl.textContent = initialsOf(current.peerName);
    if (jobEl) jobEl.textContent = current.jobTitle;
    setWaLink(current.waUrl);
    clearFeed();
    setStatus("Loading messages…");

    loadThread();
    startPolling();
  }

  contacts.forEach((contact) => {
    contact.addEventListener("click", () => activateContact(contact));
  });

  let sending = false;

  if (form) {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!current || !current.jobId || !input || sending) return;

      const body = input.value.trim();
      if (!body) return;
      if (body.length > 5000) {
        setStatus("Message is too long (5000 characters max).");
        return;
      }

      sending = true;
      if (sendBtn) sendBtn.disabled = true;

      try {
        const res = await fetch("/api/messages/" + encodeURIComponent(current.jobId), {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            ...LP.csrfHeader(),
          },
          body: JSON.stringify({ body }),
        });
        if (res.status === 401) {
          window.location.href = "/login";
          return;
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Could not send message.");

        input.value = "";
        if (data.message) appendBubble(data.message);
        syncContactPreview([data.message]);
        if (feed) feed.scrollTop = feed.scrollHeight;
        setStatus("");
      } catch (error) {
        setStatus(error.message || "Could not send message.");
        if (LP.toast) LP.toast(error.message || "Could not send message.", { type: "error" });
      } finally {
        sending = false;
        if (sendBtn) sendBtn.disabled = false;
        if (input) input.focus();
      }
    });
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && current) loadThread({ silent: true });
  });

  // Preselect the first active job, or leave the interface visible but disabled.
  if (contacts.length) {
    activateContact(contacts[0]);
  } else {
    if (input) input.disabled = true;
    if (sendBtn) sendBtn.disabled = true;
    setStatus("Accept a job to start chatting.");
  }
})();
