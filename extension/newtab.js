/**
 * Do Not Disturb — Clean New Tab Controller
 * Minimalist Momentum-style new tab synced with active focus sessions.
 */

document.addEventListener("DOMContentLoaded", () => {
  const DEFAULT_ORIGIN = "https://www.donotdistrb.com";

  const QUOTES = [
    { text: "Simplicity is about subtracting the obvious and adding the meaningful.", author: "John Maeda" },
    { text: "The successful warrior is the average person, with laser-like focus.", author: "Bruce Lee" },
    { text: "You don't need more time. You just need fewer distractions.", author: "Anonymous" },
    { text: "Concentrate all your thoughts upon the work at hand.", author: "Alexander Graham Bell" },
    { text: "Where focus goes, energy flows.", author: "Tony Robbins" },
    { text: "Do less, with more presence.", author: "Anonymous" },
    { text: "Starve your distractions, feed your focus.", author: "Anonymous" },
    { text: "One thing at a time. Most important thing first.", author: "Gary Keller" },
    { text: "Quiet the mind, and the soul will speak.", author: "Ma Jaya Sati Bhagavati" },
    { text: "Clarity precedes mastery.", author: "Robin Sharma" }
  ];

  const SCENERY = [
    "https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=2000&q=80",
    "https://images.unsplash.com/photo-1470071459604-3b5ec3a7fe05?auto=format&fit=crop&w=2000&q=80",
    "https://images.unsplash.com/photo-1441974231531-c6227db76b6e?auto=format&fit=crop&w=2000&q=80",
    "https://images.unsplash.com/photo-1502082553048-f009c37129b9?auto=format&fit=crop&w=2000&q=80",
    "https://images.unsplash.com/photo-1505118380757-91f5f5632de0?auto=format&fit=crop&w=2000&q=80"
  ];

  // DOM Elements
  const bgPhotoA = document.getElementById("bgPhotoA");
  const bgPhotoB = document.getElementById("bgPhotoB");
  const bgScrim = document.getElementById("bgScrim");
  const brandLink = document.getElementById("brandLink");
  const blocklistLink = document.getElementById("blocklistLink");
  const sessionPill = document.getElementById("sessionPill");
  const pillTimer = document.getElementById("pillTimer");
  const pillLabel = document.getElementById("pillLabel");

  const dateLine = document.getElementById("dateLine");
  const clockEl = document.getElementById("clock");
  const greetingPrefix = document.getElementById("greetingPrefix");
  const greetingComma = document.getElementById("greetingComma");
  const greetingName = document.getElementById("greetingName");

  const focusPromptWrap = document.getElementById("focusPromptWrap");
  const focusInput = document.getElementById("focusInput");
  const focusActiveWrap = document.getElementById("focusActiveWrap");
  const focusEyebrow = document.getElementById("focusEyebrow");
  const focusCheckbox = document.getElementById("focusCheckbox");
  const focusCheckIcon = document.getElementById("focusCheckIcon");
  const focusText = document.getElementById("focusText");
  const focusClearBtn = document.getElementById("focusClearBtn");

  const milestonesBlock = document.getElementById("milestonesBlock");
  const milestonesCount = document.getElementById("milestonesCount");
  const milestonesToggleBtn = document.getElementById("milestonesToggleBtn");
  const milestonesExpandBtn = document.getElementById("milestonesExpandBtn");
  const milestonePreviewRow = document.getElementById("milestonePreviewRow");
  const milestonePreviewCheckbox = document.getElementById("milestonePreviewCheckbox");
  const milestonePreviewLabel = document.getElementById("milestonePreviewLabel");
  const milestonesPopover = document.getElementById("milestonesPopover");
  const milestoneList = document.getElementById("milestoneList");
  const milestoneAddRow = document.getElementById("milestoneAddRow");
  const milestoneInput = document.getElementById("milestoneInput");
  const milestoneAddBtn = document.getElementById("milestoneAddBtn");

  const quoteWrap = document.getElementById("quoteWrap");
  const quoteText = document.getElementById("quoteText");
  const quoteAuthor = document.getElementById("quoteAuthor");

  const settingsBtn = document.getElementById("settingsBtn");
  const settingsPopover = document.getElementById("settingsPopover");
  const nameSettingInput = document.getElementById("nameSettingInput");
  const toggle24h = document.getElementById("toggle24h");
  const toggleScenery = document.getElementById("toggleScenery");
  const toggleQuote = document.getElementById("toggleQuote");

  const idleClockWrap = document.getElementById("idleClockWrap");
  const classicalTimerWrap = document.getElementById("classicalTimerWrap");
  const classicalRingProgress = document.getElementById("classicalRingProgress");
  const classicalModeBadge = document.getElementById("classicalModeBadge");
  const classicalDigits = document.getElementById("classicalDigits");
  const classicalCycleText = document.getElementById("classicalCycleText");

  const timerIdleView = document.getElementById("timerIdleView");
  const startFocusBtn = document.getElementById("startFocusBtn");
  const startFocusDuration = document.getElementById("startFocusDuration");
  const timerActiveView = document.getElementById("timerActiveView");
  const timerActiveShield = document.getElementById("timerActiveShield");
  const pauseResumeBtn = document.getElementById("pauseResumeBtn");
  const pauseIcon = document.getElementById("pauseIcon");
  const playIcon = document.getElementById("playIcon");
  const stopFocusBtn = document.getElementById("stopFocusBtn");
  const shieldHint = document.getElementById("shieldHint");

  const signedInView = document.getElementById("signedInView");
  const userAvatar = document.getElementById("userAvatar");
  const userName = document.getElementById("userName");
  const levelBadge = document.getElementById("levelBadge");
  const levelXpText = document.getElementById("levelXpText");
  const levelTitle = document.getElementById("levelTitle");
  const levelBarFill = document.getElementById("levelBarFill");
  const syncRailBtn = document.getElementById("syncRailBtn");
  const syncRailLabel = document.getElementById("syncRailLabel");
  const syncIconBtn = document.getElementById("syncIconBtn");
  const logoutIconBtn = document.getElementById("logoutIconBtn");
  const logoutConfirmModal = document.getElementById("logoutConfirmModal");
  const logoutModalEmail = document.getElementById("logoutModalEmail");
  const logoutModalCloseBtn = document.getElementById("logoutModalCloseBtn");
  const logoutClearDeviceBtn = document.getElementById("logoutClearDeviceBtn");
  const logoutKeepCopyBtn = document.getElementById("logoutKeepCopyBtn");
  const logoutCancelBtn = document.getElementById("logoutCancelBtn");

  const shortcutToast = document.getElementById("shortcutToast");
  const shortcutToastMsg = document.getElementById("shortcutToastMsg");
  const shortcutToastKey = document.getElementById("shortcutToastKey");

  const RING_CIRCUMFERENCE = 2 * Math.PI * 106;

  const DEFAULT_SHORTCUTS = [
    { id: "space", keys: ["Space"], actionType: "toggleTimer" },
    { id: "r", keys: ["R"], actionType: "resetTimer" },
    { id: "s", keys: ["S"], actionType: "skipTimer" },
    { id: "digit1", keys: ["1"], actionType: "modeFocus" },
    { id: "digit2", keys: ["2"], actionType: "modeShort" },
    { id: "digit3", keys: ["3"], actionType: "modeLong" },
    { id: "nav-f", keys: ["F"], actionType: "navFocus" },
    { id: "nav-b", keys: ["B"], actionType: "navBlocklist" },
    { id: "nav-a", keys: ["A"], actionType: "navStats" },
    { id: "nav-p", keys: ["P"], actionType: "navSettings" },
    { id: "nav-l", keys: ["L"], actionType: "navPrivacy" },
    { id: "nav-question", keys: ["?"], actionType: "navShortcuts" },
    { id: "t", keys: ["T"], actionType: "toggleTheme" },
    { id: "esc", keys: ["Esc"], actionType: "closeModal" }
  ];

  // State
  let settings = {
    name: "",
    use24h: true,
    scenery: true,
    showQuote: true
  };

  let platformSettings = {
    deepFocusMinutes: 25,
    shortBreakMinutes: 5,
    longBreakMinutes: 15,
    longBreakCadence: 4,
    strictBlocking: "STRICT",
    theme: "DARK"
  };

  let dailyFocus = {
    date: getTodayKey(),
    text: "",
    completed: false,
    updatedAt: 0
  };

  let milestones = [];
  let isEditingFocusText = false;
  let isAddingMilestone = false;
  let showTimerCenterpiece = false;

  let currentSession = null;
  let sessionTickInterval = null;
  let shuffledQuotes = [];
  let quoteIndex = 0;
  let quoteTimer = null;
  let selectedMinutes = 25;
  let savedDomains = [];
  let appOrigin = DEFAULT_ORIGIN;
  let platformSync = { user: null, storageMode: "local", syncState: "idle" };
  let platformGamification = null;
  let platformShortcuts = DEFAULT_SHORTCUTS;
  let shortcutsEnabled = true;
  let toastTimer = null;

  function getTodayKey() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function getDayOfYear() {
    const now = new Date();
    const start = new Date(now.getFullYear(), 0, 0);
    return Math.floor((now - start) / 86400000);
  }

  function hasChromeStorage() {
    return typeof chrome !== "undefined" && chrome.storage && chrome.storage.local;
  }

  function storageGet(keys) {
    return new Promise((resolve) => {
      if (hasChromeStorage()) {
        chrome.storage.local.get(keys, (res) => resolve(res || {}));
      } else {
        const out = {};
        keys.forEach((k) => {
          try {
            const raw = localStorage.getItem(k);
            if (raw !== null) out[k] = JSON.parse(raw);
          } catch {}
        });
        resolve(out);
      }
    });
  }

  function storageSet(obj) {
    if (hasChromeStorage()) {
      chrome.storage.local.set(obj);
    } else {
      Object.entries(obj).forEach(([k, v]) => {
        try {
          localStorage.setItem(k, JSON.stringify(v));
        } catch {}
      });
    }
  }

  // Clock & Greeting
  function updateClock() {
    const now = new Date();
    const hours24 = now.getHours();
    const minutes = String(now.getMinutes()).padStart(2, "0");

    if (settings.use24h) {
      clockEl.textContent = `${String(hours24).padStart(2, "0")}:${minutes}`;
    } else {
      const hours12 = hours24 % 12 || 12;
      clockEl.textContent = `${hours12}:${minutes}`;
    }

    dateLine.textContent = now.toLocaleDateString(undefined, {
      weekday: "long",
      month: "short",
      day: "numeric"
    });

    if (hours24 < 12) {
      greetingPrefix.textContent = "Good morning";
    } else if (hours24 < 17) {
      greetingPrefix.textContent = "Good afternoon";
    } else {
      greetingPrefix.textContent = "Good evening";
    }
  }

  function renderGreetingName() {
    const trimmed = (settings.name || "").trim();
    if (trimmed) {
      greetingComma.textContent = ", ";
      greetingName.textContent = trimmed;
      greetingName.style.display = "inline-block";
    } else {
      greetingComma.textContent = "";
      greetingName.textContent = "";
      greetingName.style.display = "none";
    }
  }

  // Inline Name Editing
  greetingName.addEventListener("click", () => {
    const input = document.createElement("input");
    input.type = "text";
    input.className = "name-inline-input";
    input.value = settings.name || "";
    input.maxLength = 32;

    greetingName.replaceWith(input);
    input.focus();
    input.select();

    const commit = () => {
      settings.name = input.value.trim();
      nameSettingInput.value = settings.name;
      storageSet({ dnd_newtab_settings: settings });
      input.replaceWith(greetingName);
      renderGreetingName();
    };

    input.addEventListener("blur", commit);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") input.blur();
      if (e.key === "Escape") {
        input.value = settings.name || "";
        input.blur();
      }
    });
  });

  // Daily Focus Logic
  function persistDailyFocus() {
    dailyFocus.updatedAt = Date.now();
    storageSet({ dnd_newtab_focus: dailyFocus });
  }

  function renderFocus() {
    if (isEditingFocusText) return;

    const today = getTodayKey();
    if (dailyFocus.date !== today) {
      dailyFocus = { date: today, text: "", completed: false, updatedAt: Date.now() };
      storageSet({ dnd_newtab_focus: dailyFocus });
    }

    const activeAnchor =
      currentSession && currentSession.status === "running" && currentSession.anchor
        ? currentSession.anchor.trim()
        : "";

    if (dailyFocus.text) {
      focusPromptWrap.style.display = "none";
      focusActiveWrap.classList.add("visible");
      focusEyebrow.textContent = dailyFocus.completed ? "Completed" : "Today";
      focusText.textContent = dailyFocus.text;
      focusText.classList.toggle("completed", dailyFocus.completed);
      focusCheckbox.classList.toggle("checked", dailyFocus.completed);
      focusCheckIcon.style.display = dailyFocus.completed ? "block" : "none";
    } else if (activeAnchor) {
      focusPromptWrap.style.display = "none";
      focusActiveWrap.classList.add("visible");
      focusEyebrow.textContent = "Active Focus Session";
      focusText.textContent = activeAnchor;
      focusText.classList.remove("completed");
      focusCheckbox.classList.remove("checked");
      focusCheckIcon.style.display = "none";
    } else {
      focusPromptWrap.style.display = "block";
      focusActiveWrap.classList.remove("visible");
    }
  }

  function commitPromptFocus() {
    const value = focusInput.value.trim();
    if (!value) return;
    dailyFocus = {
      date: getTodayKey(),
      text: value,
      completed: false,
      updatedAt: Date.now()
    };
    focusInput.value = "";
    persistDailyFocus();
    renderFocus();
  }

  focusInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      commitPromptFocus();
    }
  });

  focusInput.addEventListener("blur", () => {
    commitPromptFocus();
  });

  focusText.addEventListener("click", () => {
    if (isEditingFocusText) return;
    isEditingFocusText = true;

    const input = document.createElement("input");
    input.type = "text";
    input.className = "focus-inline-input";
    input.value = dailyFocus.text || (currentSession?.anchor || "");
    input.maxLength = 120;

    focusText.replaceWith(input);
    input.focus();
    input.select();

    const commit = (cancelled = false) => {
      if (!isEditingFocusText) return;
      isEditingFocusText = false;
      const nextVal = cancelled ? (dailyFocus.text || "") : input.value.trim();
      dailyFocus = {
        date: getTodayKey(),
        text: nextVal,
        completed: nextVal ? Boolean(dailyFocus.completed) : false,
        updatedAt: Date.now()
      };
      input.replaceWith(focusText);
      if (!cancelled) {
        persistDailyFocus();
      }
      renderFocus();
    };

    input.addEventListener("input", () => {
      const liveVal = input.value.trim();
      dailyFocus = {
        date: getTodayKey(),
        text: liveVal,
        completed: liveVal ? Boolean(dailyFocus.completed) : false,
        updatedAt: Date.now()
      };
      persistDailyFocus();
    });

    input.addEventListener("blur", () => commit(false));
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        input.blur();
      } else if (e.key === "Escape") {
        e.preventDefault();
        commit(true);
      }
    });
  });

  focusCheckbox.addEventListener("click", () => {
    if (!dailyFocus.text) return;
    dailyFocus.completed = !dailyFocus.completed;
    persistDailyFocus();
    renderFocus();
  });

  focusClearBtn.addEventListener("click", () => {
    dailyFocus = { date: getTodayKey(), text: "", completed: false, updatedAt: Date.now() };
    persistDailyFocus();
    renderFocus();
    focusInput.focus();
  });

  // Session Milestones Logic
  function persistMilestones() {
    const updatedAt = Date.now();
    const firstActive = milestones.find((m) => !m.completed)?.text || milestones[0]?.text || "";
    storageSet({
      dnd_session_milestones: milestones,
      dnd_session_milestones_updated_at: updatedAt,
      dnd_session_intent: firstActive
    });
  }

  function setMilestonesPopoverOpen(open, focusInput = false) {
    isAddingMilestone = open;
    if (milestonesPopover) milestonesPopover.classList.toggle("open", open);
    if (milestonesExpandBtn) milestonesExpandBtn.classList.toggle("expanded", open);
    if (milestonesToggleBtn) {
      milestonesToggleBtn.textContent = open ? "Done" : "+ Add milestone";
    }
    if (open && focusInput && milestoneInput) {
      milestoneInput.focus();
    }
  }

  function renderMilestones() {
    if (!milestoneList || !milestonesCount) return;

    if (milestones.length > 0) {
      const completedCount = milestones.filter((m) => m.completed).length;
      milestonesCount.textContent = `${completedCount}/${milestones.length}`;
      milestonesCount.style.display = "inline-flex";
      if (milestonesExpandBtn) milestonesExpandBtn.style.display = "inline-flex";
      milestoneList.style.display = "flex";
      if (milestoneAddRow) milestoneAddRow.classList.remove("no-border");

      const nextActive = milestones.find((m) => !m.completed);
      if (milestonePreviewRow && milestonePreviewCheckbox && milestonePreviewLabel) {
        milestonePreviewRow.classList.add("visible");
        if (nextActive) {
          milestonePreviewCheckbox.style.display = "inline-flex";
          milestonePreviewCheckbox.classList.remove("checked");
          milestonePreviewCheckbox.innerHTML = "";
          milestonePreviewCheckbox.dataset.milestoneId = nextActive.id;
          milestonePreviewLabel.textContent = nextActive.text;
          milestonePreviewLabel.classList.remove("done");
        } else {
          milestonePreviewCheckbox.style.display = "none";
          delete milestonePreviewCheckbox.dataset.milestoneId;
          milestonePreviewLabel.textContent = `All ${milestones.length} milestones completed`;
          milestonePreviewLabel.classList.add("done");
        }
      }
    } else {
      milestonesCount.style.display = "none";
      if (milestonesExpandBtn) milestonesExpandBtn.style.display = "none";
      milestoneList.style.display = "none";
      if (milestoneAddRow) milestoneAddRow.classList.add("no-border");
      if (milestonePreviewRow) milestonePreviewRow.classList.remove("visible");
    }

    milestoneList.innerHTML = "";
    milestones.forEach((ms) => {
      const li = document.createElement("li");
      li.className = "milestone-item";

      const cb = document.createElement("button");
      cb.type = "button";
      cb.className = `milestone-checkbox${ms.completed ? " checked" : ""}`;
      cb.setAttribute("aria-label", ms.completed ? "Mark milestone incomplete" : "Mark milestone complete");
      if (ms.completed) {
        cb.innerHTML = '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>';
      }
      cb.addEventListener("click", (e) => {
        e.stopPropagation();
        milestones = milestones.map((item) =>
          item.id === ms.id ? { ...item, completed: !item.completed } : item
        );
        persistMilestones();
        renderMilestones();
      });

      const textSpan = document.createElement("span");
      textSpan.className = `milestone-text${ms.completed ? " completed" : ""}`;
      textSpan.textContent = ms.text;
      textSpan.title = ms.text;

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "milestone-remove-btn";
      removeBtn.setAttribute("aria-label", "Remove milestone");
      removeBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>';
      removeBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        milestones = milestones.filter((item) => item.id !== ms.id);
        persistMilestones();
        renderMilestones();
      });

      li.appendChild(cb);
      li.appendChild(textSpan);
      li.appendChild(removeBtn);
      milestoneList.appendChild(li);
    });
  }

  function addMilestoneFromInput() {
    const trimmed = (milestoneInput.value || "").trim();
    if (!trimmed) return;
    milestones = [
      ...milestones,
      {
        id: `ms_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        text: trimmed,
        completed: false,
        createdAt: Date.now()
      }
    ];
    milestoneInput.value = "";
    milestoneAddBtn.disabled = true;
    persistMilestones();
    renderMilestones();
  }

  if (milestonesToggleBtn) {
    milestonesToggleBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      setMilestonesPopoverOpen(!isAddingMilestone, !isAddingMilestone);
    });
  }

  if (milestonesExpandBtn) {
    milestonesExpandBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      setMilestonesPopoverOpen(!isAddingMilestone, false);
    });
  }

  if (milestonePreviewCheckbox) {
    milestonePreviewCheckbox.addEventListener("click", (e) => {
      e.stopPropagation();
      const id = milestonePreviewCheckbox.dataset.milestoneId;
      if (!id) return;
      milestones = milestones.map((item) =>
        item.id === id ? { ...item, completed: !item.completed } : item
      );
      persistMilestones();
      renderMilestones();
    });
  }

  if (milestonePreviewRow) {
    milestonePreviewRow.addEventListener("click", (e) => {
      e.stopPropagation();
      setMilestonesPopoverOpen(!isAddingMilestone, false);
    });
  }

  document.addEventListener("click", (e) => {
    if (isAddingMilestone && milestonesBlock && !milestonesBlock.contains(e.target)) {
      setMilestonesPopoverOpen(false);
    }
  });

  if (milestoneInput) {
    milestoneInput.addEventListener("input", () => {
      milestoneAddBtn.disabled = !milestoneInput.value.trim();
    });
    milestoneInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        addMilestoneFromInput();
      } else if (e.key === "Escape") {
        setMilestonesPopoverOpen(false);
        milestoneInput.value = "";
        milestoneAddBtn.disabled = true;
      }
    });
  }

  if (milestoneAddBtn) {
    milestoneAddBtn.addEventListener("click", addMilestoneFromInput);
  }

  // Quotes (shuffled & auto-switching)
  const QUOTE_INTERVAL_MS = 25000;

  function shuffleList(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function stopQuoteRotation() {
    if (quoteTimer) {
      clearInterval(quoteTimer);
      quoteTimer = null;
    }
  }

  function advanceQuote() {
    if (shuffledQuotes.length === 0) {
      shuffledQuotes = shuffleList(QUOTES);
    }
    const prevText = shuffledQuotes[quoteIndex]?.text;
    quoteIndex += 1;
    if (quoteIndex >= shuffledQuotes.length) {
      shuffledQuotes = shuffleList(QUOTES);
      if (shuffledQuotes.length > 1 && shuffledQuotes[0].text === prevText) {
        [shuffledQuotes[0], shuffledQuotes[1]] = [shuffledQuotes[1], shuffledQuotes[0]];
      }
      quoteIndex = 0;
    }
    const q = shuffledQuotes[quoteIndex];
    quoteText.textContent = `"${q.text}"`;
    quoteAuthor.textContent = `— ${q.author}`;
  }

  function renderQuote() {
    stopQuoteRotation();
    if (!settings.showQuote) {
      quoteWrap.classList.add("hidden");
      return;
    }
    if (shuffledQuotes.length === 0) {
      shuffledQuotes = shuffleList(QUOTES);
      quoteIndex = 0;
    }
    quoteWrap.classList.remove("hidden");
    const q = shuffledQuotes[quoteIndex % shuffledQuotes.length];
    quoteText.textContent = `"${q.text}"`;
    quoteAuthor.textContent = `— ${q.author}`;

    quoteTimer = setInterval(() => {
      if (!document.hidden && settings.showQuote) {
        advanceQuote();
      }
    }, QUOTE_INTERVAL_MS);
  }

  quoteWrap.addEventListener("click", () => {
    advanceQuote();
    renderQuote();
  });

  // Scenery (shuffled dual-layer crossfade rotation)
  const SCENERY_INTERVAL_MS = 30000;

  let shuffledScenery = shuffleList(SCENERY);
  let sceneryIndex = 0;
  let sceneryTimer = null;
  let activeBgLayer = bgPhotoA;
  let nextBgLayer = bgPhotoB;

  function preloadScenery(idx) {
    const img = new Image();
    img.src = shuffledScenery[(idx + shuffledScenery.length) % shuffledScenery.length];
  }

  function advanceScenery() {
    const prevUrl = shuffledScenery[sceneryIndex];
    sceneryIndex += 1;
    if (sceneryIndex >= shuffledScenery.length) {
      shuffledScenery = shuffleList(SCENERY);
      if (shuffledScenery.length > 1 && shuffledScenery[0] === prevUrl) {
        [shuffledScenery[0], shuffledScenery[1]] = [shuffledScenery[1], shuffledScenery[0]];
      }
      sceneryIndex = 0;
    }

    nextBgLayer.style.backgroundImage = `url('${shuffledScenery[sceneryIndex]}')`;
    nextBgLayer.classList.add("visible");
    activeBgLayer.classList.remove("visible");

    const prev = activeBgLayer;
    activeBgLayer = nextBgLayer;
    nextBgLayer = prev;

    preloadScenery(sceneryIndex + 1);
  }

  function stopSceneryRotation() {
    if (sceneryTimer) {
      clearInterval(sceneryTimer);
      sceneryTimer = null;
    }
  }

  function renderScenery() {
    stopSceneryRotation();
    document.body.classList.toggle("has-scenery", Boolean(settings.scenery));
    if (settings.scenery) {
      activeBgLayer.style.backgroundImage = `url('${shuffledScenery[sceneryIndex]}')`;
      activeBgLayer.classList.add("visible");
      nextBgLayer.classList.remove("visible");
      bgScrim.classList.add("visible");
      preloadScenery(sceneryIndex + 1);

      sceneryTimer = setInterval(() => {
        if (!document.hidden) {
          advanceScenery();
        }
      }, SCENERY_INTERVAL_MS);
    } else {
      bgPhotoA.classList.remove("visible");
      bgPhotoB.classList.remove("visible");
      bgScrim.classList.remove("visible");
    }
  }

  // Settings Popover
  settingsBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const isOpen = settingsPopover.classList.toggle("open");
    settingsBtn.classList.toggle("active", isOpen);
  });

  document.addEventListener("click", (e) => {
    if (!settingsPopover.contains(e.target) && !settingsBtn.contains(e.target)) {
      settingsPopover.classList.remove("open");
      settingsBtn.classList.remove("active");
    }
  });

  nameSettingInput.addEventListener("input", () => {
    settings.name = nameSettingInput.value;
    storageSet({ dnd_newtab_settings: settings });
    renderGreetingName();
  });

  toggle24h.addEventListener("change", () => {
    settings.use24h = toggle24h.checked;
    storageSet({ dnd_newtab_settings: settings });
    updateClock();
  });

  toggleScenery.addEventListener("change", () => {
    settings.scenery = toggleScenery.checked;
    storageSet({ dnd_newtab_settings: settings });
    renderScenery();
  });

  toggleQuote.addEventListener("change", () => {
    settings.showQuote = toggleQuote.checked;
    storageSet({ dnd_newtab_settings: settings });
    renderQuote();
  });

  // Live Do Not Disturb Session Pill
  function formatCountdown(totalSeconds) {
    const s = Math.max(0, Math.floor(totalSeconds));
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  // Web Store installs always link to the live platform. Only unpacked (dev)
  // installs may follow a locally registered origin such as localhost.
  const IS_STORE_INSTALL = (() => {
    try {
      return Boolean(chrome.runtime.getManifest().update_url);
    } catch {
      return true;
    }
  })();
  const DEV_HOSTS = ["localhost", "127.0.0.1"];
  const APP_DOMAINS = ["donotdistrb.com"];

  function resolveAppOrigin(origin) {
    if (IS_STORE_INSTALL || !origin) return DEFAULT_ORIGIN;
    try {
      const parsed = new URL(origin);
      const host = parsed.hostname.toLowerCase();
      if (parsed.protocol === "http:" && DEV_HOSTS.includes(host)) return parsed.origin;
      if (
        parsed.protocol === "https:" &&
        APP_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`))
      ) {
        return parsed.origin;
      }
    } catch {}
    return DEFAULT_ORIGIN;
  }

  // Load a platform URL in this very tab via the tabs API, so the browser
  // never hands the click off to another (previously active) tab.
  function navigateThisTab(url) {
    try {
      if (chrome.tabs && chrome.tabs.getCurrent && chrome.tabs.update) {
        chrome.tabs.getCurrent((tab) => {
          if (chrome.runtime.lastError || !tab || typeof tab.id !== "number") {
            window.location.assign(url);
            return;
          }
          chrome.tabs.update(tab.id, { url }, () => {
            if (chrome.runtime.lastError) window.location.assign(url);
          });
        });
        return;
      }
    } catch {}
    window.location.assign(url);
  }

  // Intercept plain left-clicks on platform links; leave ctrl/cmd/shift/middle
  // clicks alone so "open in new tab/window" keeps working.
  document.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button !== 0) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const link = e.target.closest && e.target.closest("a[href]");
    if (!link || (link.target && link.target !== "_self")) return;
    let url;
    try {
      url = new URL(link.href);
    } catch {
      return;
    }
    if (url.origin !== appOrigin) return;
    e.preventDefault();
    navigateThisTab(url.href);
  });

  function applyAppOrigin(origin) {
    const base = resolveAppOrigin(origin);
    appOrigin = base;
    brandLink.href = base;
    sessionPill.href = base;
    blocklistLink.href = `${base}/blocklist`;
    document.querySelectorAll("[data-route]").forEach((el) => {
      const route = el.getAttribute("data-route");
      el.href = route === "/" ? base : `${base}${route}`;
    });
  }

  function applyPlatformSettings(pSettings, pTheme) {
    if (pSettings && typeof pSettings === "object") {
      platformSettings = { ...platformSettings, ...pSettings };
    }

    // Resolve theme from platform (explicit dnd-theme or settings.theme)
    let resolvedTheme = "dark";
    if (pTheme === "light" || pTheme === "dark") {
      resolvedTheme = pTheme;
    } else if (platformSettings.theme === "LIGHT") {
      resolvedTheme = "light";
    } else if (platformSettings.theme === "SYSTEM" && window.matchMedia) {
      resolvedTheme = window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
    }
    document.body.setAttribute("data-theme", resolvedTheme);

    // Sync default focus duration strictly from platform deepFocusMinutes
    const focusMins = Number(platformSettings.deepFocusMinutes);
    if (focusMins > 0) {
      selectedMinutes = focusMins;
    }
    if (startFocusDuration) {
      startFocusDuration.textContent = `${selectedMinutes}m`;
    }
  }

  function updateShieldHint() {
    const count = savedDomains.length;
    if (count > 0) {
      shieldHint.textContent = `${count} site${count === 1 ? "" : "s"} in your blocklist`;
      shieldHint.style.display = "block";
    } else {
      shieldHint.textContent = "";
      shieldHint.style.display = "none";
    }
  }

  function sendRuntimeMessage(payload) {
    return new Promise((resolve) => {
      if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.sendMessage) {
        chrome.runtime.sendMessage(payload, (res) => resolve(res || { success: true }));
      } else {
        resolve({ success: false });
      }
    });
  }

  startFocusBtn.addEventListener("click", async () => {
    const totalDuration = selectedMinutes * 60;
    const now = Date.now();
    const totalCycles = Number(platformSettings.longBreakCadence) || 4;
    const session = {
      id: `sess_${now}`,
      status: "running",
      mode: "focus",
      totalDuration,
      secondsRemaining: totalDuration,
      endsAt: now + totalDuration * 1000,
      cycle: 1,
      totalCycles,
      anchor: dailyFocus.text || ""
    };

    showTimerCenterpiece = true;
    renderSession(session);
    await sendRuntimeMessage({
      type: "DND_SYNC_SESSION",
      requestId: `newtab-start-${now}`,
      session,
      domains: savedDomains,
      redirectUrl: `${appOrigin}/blocked`,
      explicitAction: true
    });
  });

  pauseResumeBtn.addEventListener("click", async () => {
    if (!currentSession) return;
    const now = Date.now();
    const isStrict = platformSettings.strictBlocking === "STRICT";

    if (currentSession.status === "running" && currentSession.endsAt) {
      const remaining = Math.max(1, Math.round((currentSession.endsAt - now) / 1000));
      const pausedSession = {
        ...currentSession,
        status: "paused",
        secondsRemaining: remaining,
        endsAt: null
      };
      renderSession(pausedSession);
      await sendRuntimeMessage({
        type: "DND_SYNC_SESSION",
        requestId: `newtab-pause-${now}`,
        session: pausedSession,
        domains: isStrict ? savedDomains : [],
        redirectUrl: `${appOrigin}/blocked`,
        explicitAction: true
      });
    } else if (currentSession.status === "paused") {
      const remaining = Math.max(1, currentSession.secondsRemaining || selectedMinutes * 60);
      const resumedSession = {
        ...currentSession,
        status: "running",
        secondsRemaining: remaining,
        endsAt: now + remaining * 1000
      };
      renderSession(resumedSession);
      await sendRuntimeMessage({
        type: "DND_SYNC_SESSION",
        requestId: `newtab-resume-${now}`,
        session: resumedSession,
        domains: savedDomains,
        redirectUrl: `${appOrigin}/blocked`,
        explicitAction: true
      });
    }
  });

  stopFocusBtn.addEventListener("click", async () => {
    renderSession(null);
    await sendRuntimeMessage({
      type: "DND_STOP_SESSION",
      requestId: `newtab-stop-${Date.now()}`
    });
  });

  function updateClassicalRing(remaining, totalDuration) {
    const ratio = totalDuration > 0 ? Math.min(1, Math.max(0, remaining / totalDuration)) : 0;
    const offset = RING_CIRCUMFERENCE * (1 - ratio);
    classicalRingProgress.style.strokeDasharray = String(RING_CIRCUMFERENCE.toFixed(2));
    classicalRingProgress.style.strokeDashoffset = String(offset.toFixed(2));
  }

  function renderSession(session) {
    currentSession = session || null;
    if (sessionTickInterval) {
      clearInterval(sessionTickInterval);
      sessionTickInterval = null;
    }

    const isRunning = session && session.status === "running" && session.endsAt && session.endsAt > Date.now();
    const isPaused =
      session &&
      session.status === "paused" &&
      typeof session.secondsRemaining === "number" &&
      session.secondsRemaining > 0 &&
      (!session.totalDuration || session.secondsRemaining < session.totalDuration);
    const mode = session?.mode || "focus";
    const isBreak = mode === "shortBreak" || mode === "longBreak";
    const totalDuration = session?.totalDuration || selectedMinutes * 60;
    const cycle = session?.cycle || 1;
    const totalCycles = session?.totalCycles || Number(platformSettings.longBreakCadence) || 4;

    sessionPill.classList.toggle("active", Boolean(isRunning && !isBreak));
    sessionPill.classList.toggle("break", Boolean((isRunning || isPaused) && isBreak));

    classicalTimerWrap.classList.remove("shortBreak", "longBreak");
    if (mode === "shortBreak" || mode === "longBreak") {
      classicalTimerWrap.classList.add(mode);
    }

    if (isRunning || isPaused) {
      if (showTimerCenterpiece) {
        idleClockWrap.classList.add("is-hidden");
        classicalTimerWrap.classList.add("visible");
      } else {
        idleClockWrap.classList.remove("is-hidden");
        classicalTimerWrap.classList.remove("visible");
      }

      timerIdleView.style.display = "none";
      timerActiveView.classList.add("visible");
      shieldHint.style.display = "none";

      classicalModeBadge.textContent =
        mode === "focus" ? "FOCUS TIME" : mode === "shortBreak" ? "SHORT BREAK" : "LONG BREAK";
      classicalCycleText.textContent = `Cycle ${cycle} of ${totalCycles}`;

      const count = savedDomains.length;
      timerActiveShield.textContent =
        isRunning && !isBreak && count > 0
          ? `${count} site${count === 1 ? "" : "s"} guarded`
          : isPaused
          ? "Paused"
          : "Timer active";

      pauseIcon.style.display = isRunning ? "block" : "none";
      playIcon.style.display = isPaused ? "block" : "none";
      pauseResumeBtn.title = isRunning ? "Pause session" : "Resume session";
    } else {
      idleClockWrap.classList.remove("is-hidden");
      classicalTimerWrap.classList.remove("visible");

      timerIdleView.style.display = "inline-flex";
      timerActiveView.classList.remove("visible");
      shieldHint.style.display = "block";
      updateShieldHint();
    }

    if (isRunning) {
      const update = () => {
        const remaining = Math.max(0, Math.round((session.endsAt - Date.now()) / 1000));
        const formatted = formatCountdown(remaining);

        pillTimer.style.display = "inline";
        pillTimer.textContent = formatted;
        pillLabel.textContent =
          mode === "focus" ? "Focus Active" : mode === "shortBreak" ? "Short Break" : "Long Break";

        classicalDigits.textContent = formatted;
        updateClassicalRing(remaining, totalDuration);

        if (remaining <= 0) {
          clearInterval(sessionTickInterval);
          sessionTickInterval = null;
          renderSession(null);
        }
      };
      update();
      sessionTickInterval = setInterval(update, 1000);
    } else if (isPaused) {
      const remaining = Math.max(0, session.secondsRemaining || 0);
      const formatted = formatCountdown(remaining);

      pillTimer.style.display = "inline";
      pillTimer.textContent = formatted;
      pillLabel.textContent = "Paused";

      classicalDigits.textContent = formatted;
      updateClassicalRing(remaining, totalDuration);
    } else {
      pillTimer.style.display = "none";
      pillLabel.textContent = "Open Dashboard";
    }

    renderFocus();
  }

  function renderGamification(gamification) {
    platformGamification = gamification || null;
    const level = Number(gamification?.level) || 1;
    const title = gamification?.title || "Novice Focus";
    const currentXp = Number(gamification?.currentXp) || 0;
    const nextLevelXp = Number(gamification?.nextLevelXp) || 300;
    const percent =
      typeof gamification?.levelProgressPercent === "number"
        ? Math.min(100, Math.max(0, gamification.levelProgressPercent))
        : Math.min(100, Math.round((currentXp / Math.max(1, nextLevelXp)) * 100));

    levelBadge.textContent = `Lv. ${level}`;
    levelXpText.textContent = `${currentXp} / ${nextLevelXp} XP`;
    levelTitle.textContent = title;
    levelBarFill.style.width = `${percent}%`;
  }

  function renderSyncProfile(syncData) {
    platformSync = syncData || { user: null, storageMode: "local", syncState: "idle" };
    const user = platformSync.user;

    if (user) {
      const displayName = user.name || (user.email ? user.email.split("@")[0] : "User");
      const initial = (user.name || user.email || "U")[0].toUpperCase();
      signedInView.classList.add("visible");
      userName.textContent = displayName;
      userName.title = user.email || displayName;

      if (user.avatarUrl) {
        userAvatar.innerHTML = "";
        const img = document.createElement("img");
        img.src = user.avatarUrl;
        img.alt = displayName;
        userAvatar.appendChild(img);
      } else {
        userAvatar.textContent = initial;
      }

      if (syncRailBtn) syncRailBtn.style.display = "none";
      if (syncIconBtn) {
        syncIconBtn.classList.add("cloud");
        syncIconBtn.classList.toggle("syncing", platformSync.syncState === "syncing");
        syncIconBtn.title = `Synced as ${user.email || displayName} • Click to sync now`;
      }
    } else {
      signedInView.classList.remove("visible");
      if (syncRailBtn) {
        syncRailBtn.style.display = "inline-flex";
        syncRailBtn.classList.remove("cloud");
        syncRailBtn.title = "Saved to this device only • Click to sign in & sync";
      }
      if (syncRailLabel) syncRailLabel.textContent = "Sign in & Sync";
    }
  }

  function closeLogoutModal() {
    if (logoutConfirmModal) logoutConfirmModal.classList.remove("open");
  }

  async function performNewTabLogout(clearLocalDevice) {
    if (!platformSync?.user) return;
    if (logoutClearDeviceBtn) logoutClearDeviceBtn.disabled = true;
    if (logoutKeepCopyBtn) logoutKeepCopyBtn.disabled = true;
    if (logoutIconBtn) logoutIconBtn.disabled = true;

    try {
      await fetch(`${appOrigin}/api/auth/logout`, {
        method: "POST",
        credentials: "include"
      }).catch(() => {});

      try {
        const csrfRes = await fetch(`${appOrigin}/api/auth/csrf`, { credentials: "include" });
        if (csrfRes.ok) {
          const csrfJson = await csrfRes.json();
          if (csrfJson?.csrfToken) {
            await fetch(`${appOrigin}/api/auth/signout`, {
              method: "POST",
              credentials: "include",
              headers: { "Content-Type": "application/x-www-form-urlencoded" },
              body: new URLSearchParams({
                csrfToken: csrfJson.csrfToken,
                json: "true"
              })
            }).catch(() => {});
          }
        }
      } catch {}
    } finally {
      const loggedOutSync = {
        user: null,
        storageMode: "local",
        syncState: "idle",
        lastSyncedAt: null,
        clearLocalDevice: Boolean(clearLocalDevice),
        explicitLogout: true
      };

      if (clearLocalDevice) {
        dailyFocus = { date: getTodayKey(), text: "", completed: false, updatedAt: Date.now() };
        milestones = [];
        savedDomains = [];
        platformGamification = null;
        const clearedUpdates = {
          dnd_platform_sync: loggedOutSync,
          dnd_newtab_focus: dailyFocus,
          dnd_session_milestones: [],
          dnd_session_milestones_updated_at: Date.now(),
          dnd_session_intent: "",
          dnd_platform_gamification: null,
          dnd_saved_domains: [],
          dnd_domains: []
        };
        if (hasChromeStorage()) {
          chrome.storage.local.set(clearedUpdates);
        } else {
          storageSet(clearedUpdates);
        }
        renderFocus();
        renderMilestones();
        renderGamification(null);
        updateShieldHint();
      } else {
        storageSet({ dnd_platform_sync: loggedOutSync });
      }

      renderSyncProfile(loggedOutSync);
      closeLogoutModal();
      if (logoutClearDeviceBtn) logoutClearDeviceBtn.disabled = false;
      if (logoutKeepCopyBtn) logoutKeepCopyBtn.disabled = false;
      if (logoutIconBtn) logoutIconBtn.disabled = false;
    }
  }

  if (logoutIconBtn) {
    logoutIconBtn.addEventListener("click", () => {
      if (!platformSync?.user) return;
      const user = platformSync.user;
      const displayName = user.name || (user.email ? user.email.split("@")[0] : "User");
      if (logoutModalEmail) {
        logoutModalEmail.textContent = user.email || displayName;
      }
      if (logoutConfirmModal) {
        logoutConfirmModal.classList.add("open");
      }
    });
  }

  if (logoutClearDeviceBtn) {
    logoutClearDeviceBtn.addEventListener("click", () => performNewTabLogout(true));
  }
  if (logoutKeepCopyBtn) {
    logoutKeepCopyBtn.addEventListener("click", () => performNewTabLogout(false));
  }
  if (logoutCancelBtn) {
    logoutCancelBtn.addEventListener("click", closeLogoutModal);
  }
  if (logoutModalCloseBtn) {
    logoutModalCloseBtn.addEventListener("click", closeLogoutModal);
  }
  if (logoutConfirmModal) {
    logoutConfirmModal.addEventListener("click", (e) => {
      if (e.target === logoutConfirmModal) {
        closeLogoutModal();
      }
    });
  }

  async function triggerCloudSync() {
    if (!platformSync?.user) {
      navigateThisTab(`${appOrigin}/?sync=1`);
      return;
    }

    if (syncIconBtn) {
      syncIconBtn.classList.add("syncing");
      syncIconBtn.title = "Syncing...";
    }

    try {
      const res = await fetch(`${appOrigin}/api/sync`, { credentials: "include" });
      if (res.ok) {
        const json = await res.json();
        const updates = {};
        if (json?.data?.settings) {
          updates.dnd_platform_settings = json.data.settings;
          applyPlatformSettings(json.data.settings, null);
        }
        if (json?.data?.gamification) {
          updates.dnd_platform_gamification = json.data.gamification;
          renderGamification(json.data.gamification);
        }
        if (Array.isArray(json?.data?.milestones)) {
          updates.dnd_session_milestones = json.data.milestones;
          updates.dnd_session_milestones_updated_at = Date.now();
          milestones = json.data.milestones;
          renderMilestones();
        }
        if (Object.keys(updates).length > 0) {
          storageSet(updates);
        }
        if (syncIconBtn) syncIconBtn.title = "Synced • Click to sync now";
      } else if (res.status === 401) {
        navigateThisTab(`${appOrigin}/?sync=1`);
      } else if (syncIconBtn) {
        syncIconBtn.title = "Sync failed • Click to retry";
      }
    } catch {
      navigateThisTab(`${appOrigin}/?sync=1`);
    } finally {
      if (syncIconBtn) syncIconBtn.classList.remove("syncing");
    }
  }

  if (syncIconBtn) {
    syncIconBtn.addEventListener("click", triggerCloudSync);
  }

  if (syncRailBtn) {
    syncRailBtn.addEventListener("click", triggerCloudSync);
  }

  async function refreshAuthStatus() {
    try {
      const res = await fetch(`${appOrigin}/api/auth/me`, { credentials: "include" });
      if (!res.ok) return;
      const json = await res.json();
      const serverUser = json?.authenticated && json?.user ? json.user : null;
      const currentUserId = platformSync?.user?.id || null;
      const serverUserId = serverUser?.id || null;

      if (serverUserId !== currentUserId) {
        const nextSync = serverUser
          ? {
              user: {
                id: serverUser.id,
                email: serverUser.email || null,
                name: serverUser.name || null,
                avatarUrl: serverUser.avatarUrl || null
              },
              storageMode: "cloud",
              syncState: "synced",
              lastSyncedAt: new Date().toISOString()
            }
          : {
              user: null,
              storageMode: "local",
              syncState: "idle",
              lastSyncedAt: null
            };
        storageSet({ dnd_platform_sync: nextSync });
        renderSyncProfile(nextSync);
      }
    } catch {}
  }

  // Initialize
  async function init() {
    const data = await storageGet([
      "dnd_newtab_settings",
      "dnd_scenery_default_v2",
      "dnd_newtab_focus",
      "dnd_session_milestones",
      "dnd_session",
      "dnd_app_origin",
      "dnd_domains",
      "dnd_saved_domains",
      "dnd_platform_settings",
      "dnd_platform_theme",
      "dnd_platform_gamification",
      "dnd_platform_sync",
      "dnd_platform_shortcuts",
      "dnd_shortcuts_enabled"
    ]);

    if (data.dnd_newtab_settings) {
      settings = { ...settings, ...data.dnd_newtab_settings };
    }
    if (!data.dnd_scenery_default_v2) {
      settings.scenery = true;
      storageSet({ dnd_newtab_settings: settings, dnd_scenery_default_v2: true });
    }

    if (data.dnd_newtab_focus && data.dnd_newtab_focus.date === getTodayKey()) {
      dailyFocus = data.dnd_newtab_focus;
    }

    if (Array.isArray(data.dnd_session_milestones)) {
      milestones = data.dnd_session_milestones;
    }

    if (Array.isArray(data.dnd_saved_domains) && data.dnd_saved_domains.length > 0) {
      savedDomains = data.dnd_saved_domains;
    } else if (Array.isArray(data.dnd_domains) && data.dnd_domains.length > 0) {
      savedDomains = data.dnd_domains;
    }

    nameSettingInput.value = settings.name || "";
    toggle24h.checked = Boolean(settings.use24h);
    toggleScenery.checked = Boolean(settings.scenery);
    toggleQuote.checked = settings.showQuote !== false;

    applyPlatformSettings(data.dnd_platform_settings, data.dnd_platform_theme);
    applyAppOrigin(data.dnd_app_origin);
    renderGreetingName();
    renderScenery();
    renderQuote();
    updateClock();
    setInterval(updateClock, 1000);

    renderSession(data.dnd_session);
    renderFocus();
    renderMilestones();
    renderGamification(data.dnd_platform_gamification);
    renderSyncProfile(data.dnd_platform_sync);
    refreshAuthStatus();

    window.addEventListener("focus", refreshAuthStatus);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        refreshAuthStatus();
      }
    });
    if (Array.isArray(data.dnd_platform_shortcuts) && data.dnd_platform_shortcuts.length > 0) {
      platformShortcuts = data.dnd_platform_shortcuts;
    }
    if (typeof data.dnd_shortcuts_enabled === "boolean") {
      shortcutsEnabled = data.dnd_shortcuts_enabled;
    }

    if (hasChromeStorage() && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== "local") return;
        if (changes.dnd_platform_settings || changes.dnd_platform_theme) {
          applyPlatformSettings(
            changes.dnd_platform_settings ? changes.dnd_platform_settings.newValue : platformSettings,
            changes.dnd_platform_theme ? changes.dnd_platform_theme.newValue : null
          );
        }
        if (changes.dnd_platform_gamification) {
          renderGamification(changes.dnd_platform_gamification.newValue);
        }
        if (changes.dnd_platform_sync) {
          renderSyncProfile(changes.dnd_platform_sync.newValue);
        }
        if (changes.dnd_platform_shortcuts && Array.isArray(changes.dnd_platform_shortcuts.newValue)) {
          platformShortcuts = changes.dnd_platform_shortcuts.newValue;
        }
        if (changes.dnd_shortcuts_enabled && typeof changes.dnd_shortcuts_enabled.newValue === "boolean") {
          shortcutsEnabled = changes.dnd_shortcuts_enabled.newValue;
        }
        if (changes.dnd_saved_domains) {
          savedDomains = changes.dnd_saved_domains.newValue || [];
          updateShieldHint();
        }
        if (changes.dnd_domains && Array.isArray(changes.dnd_domains.newValue) && changes.dnd_domains.newValue.length > 0) {
          savedDomains = changes.dnd_domains.newValue;
          updateShieldHint();
        }
        if (changes.dnd_session) {
          renderSession(changes.dnd_session.newValue);
        }
        if (changes.dnd_newtab_focus) {
          const nextFocus = changes.dnd_newtab_focus.newValue;
          if (nextFocus && typeof nextFocus === "object") {
            dailyFocus = {
              date: nextFocus.date || getTodayKey(),
              text: nextFocus.text || "",
              completed: Boolean(nextFocus.completed),
              updatedAt: typeof nextFocus.updatedAt === "number" ? nextFocus.updatedAt : Date.now()
            };
          } else {
            dailyFocus = { date: getTodayKey(), text: "", completed: false, updatedAt: Date.now() };
          }
          renderFocus();
        }
        if (changes.dnd_session_milestones) {
          milestones = Array.isArray(changes.dnd_session_milestones.newValue)
            ? changes.dnd_session_milestones.newValue
            : [];
          renderMilestones();
        }
        if (changes.dnd_app_origin) {
          applyAppOrigin(changes.dnd_app_origin.newValue);
        }
      });
    } else {
      window.addEventListener("storage", (e) => {
        if (e.key === "dnd_newtab_focus" && e.newValue) {
          try {
            dailyFocus = JSON.parse(e.newValue);
            renderFocus();
          } catch {}
        } else if (e.key === "dnd_session_milestones" && e.newValue) {
          try {
            const parsed = JSON.parse(e.newValue);
            if (Array.isArray(parsed)) {
              milestones = parsed;
              renderMilestones();
            }
          } catch {}
        }
      });
    }
  }

  // Keyboard Shortcuts (synced with Do Not Disturb platform)
  function showShortcutToast(msg, keyLabel) {
    if (toastTimer) clearTimeout(toastTimer);
    shortcutToastMsg.textContent = msg;
    shortcutToastKey.textContent = keyLabel;
    shortcutToast.classList.add("visible");
    toastTimer = setTimeout(() => {
      shortcutToast.classList.remove("visible");
    }, 1800);
  }

  function doesKeyEventMatchShortcut(e, keys) {
    if (!keys || keys.length === 0) return false;
    const requiresCtrl = keys.some((k) => k.toLowerCase() === "ctrl" || k.toLowerCase() === "control");
    const requiresAlt = keys.some((k) => k.toLowerCase() === "alt");
    const requiresShift = keys.some((k) => k.toLowerCase() === "shift");
    const requiresMeta = keys.some((k) => k.toLowerCase() === "meta" || k.toLowerCase() === "cmd");

    if (Boolean(e.ctrlKey) !== requiresCtrl) return false;
    if (Boolean(e.altKey) !== requiresAlt) return false;
    if (Boolean(e.shiftKey) !== requiresShift) return false;
    if (Boolean(e.metaKey) !== requiresMeta) return false;

    const primaryKey = keys.find(
      (k) => !["ctrl", "control", "alt", "shift", "meta", "cmd"].includes(k.toLowerCase())
    );
    if (!primaryKey) return false;

    if (primaryKey.toLowerCase() === "space") return e.code === "Space";
    if (primaryKey.toLowerCase() === "esc" || primaryKey.toLowerCase() === "escape") {
      return e.key === "Escape";
    }
    return e.key.toLowerCase() === primaryKey.toLowerCase();
  }

  async function startModeSession(mode) {
    const now = Date.now();
    const mins =
      mode === "shortBreak"
        ? Number(platformSettings.shortBreakMinutes) || 5
        : mode === "longBreak"
        ? Number(platformSettings.longBreakMinutes) || 15
        : Number(platformSettings.deepFocusMinutes) || 25;
    const totalDuration = mins * 60;
    const totalCycles = Number(platformSettings.longBreakCadence) || 4;
    const session = {
      id: `sess_${now}`,
      status: "running",
      mode,
      totalDuration,
      secondsRemaining: totalDuration,
      endsAt: now + totalDuration * 1000,
      cycle: currentSession?.cycle || 1,
      totalCycles,
      anchor: dailyFocus.text || ""
    };

    showTimerCenterpiece = true;
    renderSession(session);
    await sendRuntimeMessage({
      type: "DND_SYNC_SESSION",
      requestId: `newtab-mode-${now}`,
      session,
      domains: mode === "focus" ? savedDomains : [],
      redirectUrl: `${appOrigin}/blocked`,
      explicitAction: true
    });
  }

  window.addEventListener("keydown", async (e) => {
    if (e.key === "Escape" && !e.defaultPrevented) {
      settingsPopover.classList.remove("open");
      settingsBtn.classList.remove("active");
      setMilestonesPopoverOpen(false);
      closeLogoutModal();
      if (document.activeElement && typeof document.activeElement.blur === "function" && document.activeElement !== document.body) {
        document.activeElement.blur();
      }
      return;
    }

    if (!shortcutsEnabled) return;

    const target = e.target;
    if (target) {
      const tagName = target.tagName ? target.tagName.toUpperCase() : "";
      if (
        tagName === "INPUT" ||
        tagName === "TEXTAREA" ||
        tagName === "SELECT" ||
        target.isContentEditable ||
        target.getAttribute?.("role") === "textbox"
      ) {
        return;
      }
    }

    const matched = platformShortcuts.find((s) => doesKeyEventMatchShortcut(e, s.keys));
    if (!matched) return;

    const keyLabel = matched.keys.join(" + ");
    switch (matched.actionType) {
      case "toggleTimer": {
        e.preventDefault();
        const isActive =
          currentSession &&
          ((currentSession.status === "running" && currentSession.endsAt > Date.now()) ||
            (currentSession.status === "paused" &&
              typeof currentSession.secondsRemaining === "number" &&
              currentSession.secondsRemaining > 0 &&
              (!currentSession.totalDuration || currentSession.secondsRemaining < currentSession.totalDuration)));
        if (isActive) {
          const wasRunning = currentSession.status === "running";
          pauseResumeBtn.click();
          showShortcutToast(wasRunning ? "Timer Paused" : "Timer Resumed", keyLabel);
        } else {
          startFocusBtn.click();
          showShortcutToast("Timer Started", keyLabel);
        }
        return;
      }
      case "resetTimer":
        e.preventDefault();
        stopFocusBtn.click();
        showShortcutToast("Timer Reset", keyLabel);
        return;
      case "skipTimer": {
        e.preventDefault();
        const nextMode = currentSession?.mode === "focus" ? "shortBreak" : "focus";
        await startModeSession(nextMode);
        showShortcutToast(
          nextMode === "shortBreak" ? "Skipped to Short Break" : "Skipped to Focus",
          keyLabel
        );
        return;
      }
      case "modeFocus":
        e.preventDefault();
        await startModeSession("focus");
        showShortcutToast("Switched to Focus Session", keyLabel);
        return;
      case "modeShort":
        e.preventDefault();
        await startModeSession("shortBreak");
        showShortcutToast("Switched to Short Break", keyLabel);
        return;
      case "modeLong":
        e.preventDefault();
        await startModeSession("longBreak");
        showShortcutToast("Switched to Long Break", keyLabel);
        return;
      case "toggleTheme": {
        e.preventDefault();
        const currentTheme = document.body.getAttribute("data-theme") || "dark";
        const nextTheme = currentTheme === "dark" ? "light" : "dark";
        document.body.setAttribute("data-theme", nextTheme);
        storageSet({ dnd_platform_theme: nextTheme });
        showShortcutToast(nextTheme === "dark" ? "Dark Theme Active" : "Light Theme Active", keyLabel);
        return;
      }
      case "navFocus":
        e.preventDefault();
        navigateThisTab(appOrigin);
        return;
      case "navBlocklist":
        e.preventDefault();
        navigateThisTab(`${appOrigin}/blocklist`);
        return;
      case "navStats":
        e.preventDefault();
        navigateThisTab(`${appOrigin}/statistics`);
        return;
      case "navSettings":
        e.preventDefault();
        navigateThisTab(`${appOrigin}/settings`);
        return;
      case "navPrivacy":
        e.preventDefault();
        navigateThisTab(`${appOrigin}/privacy`);
        return;
      case "navShortcuts":
        e.preventDefault();
        navigateThisTab(`${appOrigin}/shortcuts`);
        return;
      case "closeModal":
        e.preventDefault();
        settingsPopover.classList.remove("open");
        settingsBtn.classList.remove("active");
        showShortcutToast("Dismissed overlays", keyLabel);
        return;
    }
  });

  init();
});
