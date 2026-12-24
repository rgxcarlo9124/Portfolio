(() => {
  const root = document.documentElement;
  const themeToggle = document.getElementById("themeToggle");
  const form = document.getElementById("guestbookForm");
  const nameInput = document.getElementById("nameInput");
  const messageInput = document.getElementById("messageInput");
  const nameCounter = document.getElementById("nameCounter");
  const messageCounter = document.getElementById("messageCounter");
  const nameError = document.getElementById("nameError");
  const messageError = document.getElementById("messageError");
  const submitBtn = document.getElementById("submitBtn");
  const messagesList = document.getElementById("messagesList");
  const emptyState = document.getElementById("emptyState");
  const emptyTitle = document.getElementById("emptyTitle");
  const emptyDesc = document.getElementById("emptyDesc");
  const totalCountEl = document.getElementById("totalCount");
  const visibleCountEl = document.getElementById("visibleCount");
  const searchInput = document.getElementById("searchInput");
  const sortToggle = document.getElementById("sortToggle");
  const sortLabel = document.getElementById("sortLabel");
  const refreshBtn = document.getElementById("refreshBtn");
  const toastEl = document.getElementById("toast");

  const MIN_NAME = Number(form?.dataset.minName || 1);
  const MAX_NAME = Number(form?.dataset.maxName || 50);
  const MIN_MSG = Number(form?.dataset.minMessage || 3);
  const MAX_MSG = Number(form?.dataset.maxMessage || 500);

  let currentSort = sortToggle?.dataset.sort === "asc" ? "asc" : "desc";
  let cachedMessages = [];
  let toastTimer = null;

  // Deterministic soft avatar palette (no inline styles required for safety? safe style properties only)
  const AVATAR_PALETTE = [
    ["rgba(15, 107, 93, 0.14)", "#0f6b5d"],
    ["rgba(194, 75, 50, 0.14)", "#b8442c"],
    ["rgba(55, 89, 158, 0.14)", "#37599e"],
    ["rgba(133, 92, 168, 0.14)", "#744b96"],
    ["rgba(180, 118, 22, 0.15)", "#9a6310"],
  ];

  const getAvatarColors = (name) => {
    let hash = 0;
    for (let i = 0; i < name.length; i += 1) {
      hash = (hash * 31 + name.charCodeAt(i)) % 997;
    }
    return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length];
  };

  const applyAvatarColors = (avatar, name) => {
    if (root.getAttribute("data-theme") === "dark") {
      avatar.style.backgroundColor = "";
      avatar.style.color = "";
    } else {
      const [bg, fg] = getAvatarColors(name || "");
      avatar.style.backgroundColor = bg;
      avatar.style.color = fg;
    }
  };

  // Theme toggle
  const THEME_KEY = "guestbook-theme";
  const applyTheme = (theme) => {
    root.setAttribute("data-theme", theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute("content", theme === "dark" ? "#0F1211" : "#F8F6F1");
    }
    document.querySelectorAll(".message-card").forEach((card) => {
      const avatar = card.querySelector(".avatar");
      const name = card.querySelector(".author-name")?.textContent || "";
      if (avatar) applyAvatarColors(avatar, name);
    });
  };

  const savedTheme = (() => {
    try {
      return localStorage.getItem(THEME_KEY);
    } catch {
      return null;
    }
  })();

  const preferredDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  applyTheme(savedTheme === "dark" || savedTheme === "light" ? savedTheme : preferredDark ? "dark" : "light");

  themeToggle?.addEventListener("click", () => {
    const next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
    applyTheme(next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // Ignore storage errors
    }
  });

  // Toast helper (uses textContent only — safe against XSS)
  const showToast = (text, isError = false) => {
    if (!toastEl) return;
    toastEl.textContent = text;
    toastEl.classList.toggle("is-error", isError);
    toastEl.classList.add("is-visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toastEl.classList.remove("is-visible");
    }, 3000);
  };

  // Format ISO timestamp to friendly local label
  const formatTime = (isoString) => {
    if (!isoString) return "";
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return isoString;

    const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
    if (diffSec >= 0 && diffSec < 45) return "Just now";
    if (diffSec >= 45 && diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
    if (diffSec >= 3600 && diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;

    return date.toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      year: date.getFullYear() === new Date().getFullYear() ? undefined : "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  };

  // Build message card strictly with DOM APIs + textContent (never innerHTML with user input)
  const createMessageCard = (entry, highlight = false) => {
    const article = document.createElement("article");
    article.className = highlight ? "message-card card is-new" : "message-card card";
    article.dataset.id = String(entry.id);
    article.dataset.timestamp = entry.created_at;

    const head = document.createElement("header");
    head.className = "message-head";

    const authorWrap = document.createElement("div");
    authorWrap.className = "author-wrap";

    const avatar = document.createElement("div");
    avatar.className = "avatar";
    avatar.setAttribute("aria-hidden", "true");
    const firstChar = (entry.name || "?").trim().charAt(0).toUpperCase() || "?";
    avatar.textContent = firstChar;
    applyAvatarColors(avatar, entry.name || "");

    const authorMeta = document.createElement("div");
    authorMeta.className = "author-meta";

    const authorName = document.createElement("span");
    authorName.className = "author-name";
    authorName.textContent = entry.name;

    const timeEl = document.createElement("time");
    timeEl.className = "message-time mono";
    timeEl.dateTime = entry.created_at;
    timeEl.textContent = formatTime(entry.created_at);
    timeEl.title = entry.created_at;

    authorMeta.append(authorName, timeEl);
    authorWrap.append(avatar, authorMeta);

    const entryId = document.createElement("span");
    entryId.className = "entry-id mono";
    entryId.textContent = `#${entry.id}`;

    head.append(authorWrap, entryId);

    const body = document.createElement("p");
    body.className = "message-body";
    body.textContent = entry.message;

    article.append(head, body);
    return article;
  };

  // Update character counters
  const updateCounter = (input, counterEl, maxLen) => {
    if (!input || !counterEl) return;
    const len = input.value.length;
    counterEl.textContent = `${len} / ${maxLen}`;
    counterEl.classList.toggle("is-warn", len >= Math.floor(maxLen * 0.85) && len < maxLen);
    counterEl.classList.toggle("is-limit", len >= maxLen);
  };

  const setFieldError = (input, errorEl, msg) => {
    if (input) input.classList.toggle("is-invalid", Boolean(msg));
    if (errorEl) errorEl.textContent = msg || "";
  };

  const clearErrors = () => {
    setFieldError(nameInput, nameError, "");
    setFieldError(messageInput, messageError, "");
  };

  const validateClient = () => {
    const errors = {};
    const trimmedName = (nameInput?.value || "").trim();
    const trimmedMsg = (messageInput?.value || "").trim();

    if (trimmedName.length < MIN_NAME) {
      errors.name = "Please enter your name.";
    } else if (trimmedName.length > MAX_NAME) {
      errors.name = `Name must be ${MAX_NAME} characters or fewer.`;
    }

    if (trimmedMsg.length < MIN_MSG) {
      errors.message = `Message must be at least ${MIN_MSG} characters long.`;
    } else if (trimmedMsg.length > MAX_MSG) {
      errors.message = `Message must be ${MAX_MSG} characters or fewer.`;
    }

    return errors;
  };

  // Render messages respecting the search filter
  const renderMessages = (messages, highlightId = null) => {
    if (!messagesList) return;
    const query = (searchInput?.value || "").trim().toLowerCase();
    const filtered = query
      ? messages.filter(
          (m) =>
            m.name.toLowerCase().includes(query) ||
            m.message.toLowerCase().includes(query)
        )
      : messages;

    messagesList.textContent = "";
    const fragment = document.createDocumentFragment();
    filtered.forEach((entry) => {
      fragment.appendChild(createMessageCard(entry, entry.id === highlightId));
    });
    messagesList.appendChild(fragment);

    if (visibleCountEl) {
      visibleCountEl.textContent = String(filtered.length);
    }

    if (emptyState) {
      const isEmpty = filtered.length === 0;
      emptyState.hidden = !isEmpty;
      if (isEmpty && emptyTitle && emptyDesc) {
        if (query && messages.length > 0) {
          emptyTitle.textContent = "No matching messages";
          emptyDesc.textContent = "Try a different search term or clear the filter box.";
        } else {
          emptyTitle.textContent = "No messages yet";
          emptyDesc.textContent = "Be the first visitor to sign the guestbook using the form.";
        }
      }
    }
  };

  // Read initial server-rendered cards into memory & format timestamps locally
  const hydrateInitialCards = () => {
    if (!messagesList) return;
    const cards = Array.from(messagesList.querySelectorAll(".message-card"));
    cachedMessages = cards.map((card) => {
      const id = Number(card.dataset.id || 0);
      const createdAt = card.dataset.timestamp || "";
      const name = card.querySelector(".author-name")?.textContent || "";
      const message = card.querySelector(".message-body")?.textContent || "";
      return { id, name, message, created_at: createdAt };
    });

    cards.forEach((card) => {
      const timeEl = card.querySelector(".message-time");
      if (timeEl && card.dataset.timestamp) {
        timeEl.title = card.dataset.timestamp;
        timeEl.textContent = formatTime(card.dataset.timestamp);
      }
    });
  };

  // Fetch latest messages from API
  const fetchMessages = async (showFeedback = false) => {
    if (refreshBtn) refreshBtn.classList.add("is-spinning");
    try {
      const res = await fetch(`/api/messages?sort=${encodeURIComponent(currentSort)}`, {
        headers: { Accept: "application/json" },
      });
      if (!res.ok) throw new Error("Failed to load messages.");
      const data = await res.json();
      cachedMessages = Array.isArray(data.messages) ? data.messages : [];
      if (totalCountEl && typeof data.total === "number") {
        totalCountEl.textContent = String(data.total);
      }
      renderMessages(cachedMessages);
      if (showFeedback) showToast("Messages refreshed.");
    } catch {
      if (showFeedback) showToast("Could not refresh messages. Please try again.", true);
    } finally {
      window.setTimeout(() => refreshBtn?.classList.remove("is-spinning"), 250);
    }
  };

  // Wire up counters and live error clearing
  if (nameInput) {
    nameInput.addEventListener("input", () => {
      updateCounter(nameInput, nameCounter, MAX_NAME);
      if (nameError?.textContent) setFieldError(nameInput, nameError, "");
    });
    updateCounter(nameInput, nameCounter, MAX_NAME);
  }

  if (messageInput) {
    messageInput.addEventListener("input", () => {
      updateCounter(messageInput, messageCounter, MAX_MSG);
      if (messageError?.textContent) setFieldError(messageInput, messageError, "");
    });
    messageInput.addEventListener("keydown", (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
        event.preventDefault();
        form?.requestSubmit();
      }
    });
    updateCounter(messageInput, messageCounter, MAX_MSG);
  }

  // AJAX submit handler (falls back gracefully to /messages when JS is disabled)
  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearErrors();

    const clientErrors = validateClient();
    if (Object.keys(clientErrors).length > 0) {
      setFieldError(nameInput, nameError, clientErrors.name);
      setFieldError(messageInput, messageError, clientErrors.message);
      if (clientErrors.name) nameInput?.focus();
      else if (clientErrors.message) messageInput?.focus();
      return;
    }

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.classList.add("is-loading");
    }

    try {
      const response = await fetch("/api/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          name: nameInput?.value || "",
          message: messageInput?.value || "",
        }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        const errs = data.errors || {};
        setFieldError(nameInput, nameError, errs.name || "");
        setFieldError(messageInput, messageError, errs.message || "");
        showToast(errs.name || errs.message || "Could not post your message.", true);
        return;
      }

      if (data.entry) {
        if (currentSort === "asc") {
          cachedMessages.push(data.entry);
        } else {
          cachedMessages.unshift(data.entry);
        }
        renderMessages(cachedMessages, data.entry.id);
      }

      if (totalCountEl && typeof data.total === "number") {
        totalCountEl.textContent = String(data.total);
      }

      if (messageInput) messageInput.value = "";
      updateCounter(nameInput, nameCounter, MAX_NAME);
      updateCounter(messageInput, messageCounter, MAX_MSG);
      showToast("Thanks for signing the guestbook!");
      messageInput?.focus();
    } catch {
      showToast("Network error. Please try again.", true);
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.classList.remove("is-loading");
      }
    }
  });

  // Search filter
  searchInput?.addEventListener("input", () => {
    renderMessages(cachedMessages);
  });

  // Sort toggle
  sortToggle?.addEventListener("click", () => {
    currentSort = currentSort === "desc" ? "asc" : "desc";
    sortToggle.dataset.sort = currentSort;
    if (sortLabel) sortLabel.textContent = currentSort === "asc" ? "Oldest" : "Newest";
    fetchMessages(false);
  });

  // Refresh button
  refreshBtn?.addEventListener("click", () => {
    fetchMessages(true);
  });

  // Initialize
  hydrateInitialCards();

  // Refresh relative timestamps every minute
  window.setInterval(() => {
    document.querySelectorAll(".message-card .message-time").forEach((el) => {
      const iso = el.getAttribute("datetime");
      if (iso) el.textContent = formatTime(iso);
    });
  }, 60000);
})();
