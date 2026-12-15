/**
 * Do Not Disturb — Extension Popup Controller
 * Renders the live timer, cycle, focus goal and website shield status, and
 * stays in sync with the web app / new tab while it is open.
 */

document.addEventListener("DOMContentLoaded", async () => {
  const DEFAULT_ORIGIN = "https://www.donotdistrb.com";
  const APP_DOMAINS = ["donotdistrb.com"];
  const DEV_HOSTS = ["localhost", "127.0.0.1"];
  const DETACHED_URL = chrome.runtime.getURL("popup.html?detached=true");

  // Web Store installs always use the live platform; only unpacked (dev)
  // installs may follow a locally registered origin such as localhost.
  const IS_STORE_INSTALL = (() => {
    try {
      return Boolean(chrome.runtime.getManifest().update_url);
    } catch {
      return true;
    }
  })();

  const $ = (id) => document.getElementById(id);
  const shieldBadge = $("shieldBadge");
  const shieldStatusText = $("shieldStatusText");
  const modeTag = $("modeTag");
  const cycleTag = $("cycleTag");
  const anchorBox = $("anchorBox");
  const anchorText = $("anchorText");
  const countdownDigits = $("countdownDigits");
  const countdownState = $("countdownState");
  const progressTrack = $("progressTrack");
  const progressFill = $("progressFill");
  const shieldDetails = $("shieldDetails");
  const shieldStateTag = $("shieldStateTag");
  const openDashboardBtn = $("openDashboardBtn");
  const pauseResumeBtn = $("pauseResumeBtn");
  const pauseResumeLabel = $("pauseResumeLabel");
  const pauseIcon = $("pauseIcon");
  const resumeIcon = $("resumeIcon");
  const pauseConfirm = $("pauseConfirm");
  const pauseConfirmYes = $("pauseConfirmYes");
  const pauseConfirmNo = $("pauseConfirmNo");
  const popOutBtn = $("popOutBtn");
  const brandLink = $("brandLink");
  const brandLogo = $("brandLogo");

  const isDetached = new URLSearchParams(window.location.search).get("detached") === "true";
  if (isDetached) document.body.classList.add("detached");

  let platformSettings = {
    deepFocusMinutes: 25,
    shortBreakMinutes: 5,
    longBreakMinutes: 15,
    longBreakCadence: 4,
    strictBlocking: "STRICT",
    theme: "DARK",
  };
  let session = null;
  let savedDomains = [];
  let appOrigin = DEFAULT_ORIGIN;
  let tickInterval = null;
  let busy = false;

  // ---------- Helpers ----------

  function resolveAppOrigin(origin) {
    if (IS_STORE_INSTALL || !origin) return DEFAULT_ORIGIN;
    try {
      const parsed = new URL(origin);
      const host = parsed.hostname.toLowerCase();
      if (parsed.protocol === "http:" && DEV_HOSTS.includes(host)) return parsed.origin;
      if (parsed.protocol === "https:" && APP_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`))) {
        return parsed.origin;
      }
    } catch {}
    return DEFAULT_ORIGIN;
  }

  function formatTime(totalSeconds) {
    const s = Math.max(0, Math.floor(totalSeconds));
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  function minutesSetting(key, fallback) {
    const n = Number(platformSettings[key]);
    return n > 0 ? n : fallback;
  }

  function durationForMode(mode) {
    if (mode === "shortBreak") return minutesSetting("shortBreakMinutes", 5) * 60;
    if (mode === "longBreak") return minutesSetting("longBreakMinutes", 15) * 60;
    return minutesSetting("deepFocusMinutes", 25) * 60;
  }

  function remainingSeconds(s) {
    if (s.status === "running" && s.endsAt) {
      return Math.max(0, Math.round((s.endsAt - Date.now()) / 1000));
    }
    return Math.max(0, Number(s.secondsRemaining) || 0);
  }

  function resolveTheme(rawTheme) {
    if (rawTheme === "light" || rawTheme === "dark") return rawTheme;
    if (platformSettings.theme === "LIGHT") return "light";
    if (platformSettings.theme === "SYSTEM" && window.matchMedia) {
      return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
    }
    return "dark";
  }

  // Uses the attribute (not the .hidden property) so it also works on SVG icons
  function show(el, visible) {
    if (el) el.toggleAttribute("hidden", !visible);
  }

  // Detached mini window: size the window to its content so nothing is cut off
  let lastFitHeight = 0;
  function fitDetachedWindow() {
    if (!isDetached || !chrome.windows) return;
    requestAnimationFrame(() => {
      const chrome_ = Math.max(0, window.outerHeight - window.innerHeight);
      const height = Math.ceil(document.documentElement.scrollHeight + chrome_);
      if (Math.abs(height - lastFitHeight) < 2) return;
      lastFitHeight = height;
      chrome.windows.getCurrent((win) => {
        if (chrome.runtime.lastError || !win) return;
        chrome.windows.update(win.id, { height }).catch(() => {});
      });
    });
  }

  // ---------- State ----------

  async function readState() {
    let status = null;
    try {
      status = await chrome.runtime.sendMessage({
        type: "DND_GET_STATUS",
        requestId: `popup-${Date.now()}`,
      });
    } catch (err) {
      console.warn("[DND Extension Popup] Background unavailable, using stored state:", err);
    }

    let local = {};
    try {
      local = await chrome.storage.local.get([
        "dnd_session",
        "dnd_blocking",
        "dnd_domains",
        "dnd_saved_domains",
        "dnd_app_origin",
        "dnd_platform_settings",
        "dnd_platform_theme",
      ]);
    } catch {}

    if (local.dnd_platform_settings && typeof local.dnd_platform_settings === "object") {
      platformSettings = { ...platformSettings, ...local.dnd_platform_settings };
    }
    appOrigin = resolveAppOrigin(local.dnd_app_origin);
    savedDomains = Array.isArray(local.dnd_saved_domains) && local.dnd_saved_domains.length > 0
      ? local.dnd_saved_domains
      : Array.isArray(local.dnd_domains) ? local.dnd_domains : [];

    session = (status && status.activeSession) || local.dnd_session || null;
    if (session && session.status !== "running" && session.status !== "paused") session = null;

    return {
      isBlocking: Boolean(status ? status.isBlockingActive : local.dnd_blocking),
      ruleCount: (status && status.ruleCount) || (Array.isArray(local.dnd_domains) ? local.dnd_domains.length : 0),
      theme: resolveTheme(local.dnd_platform_theme),
    };
  }

  // ---------- Rendering ----------

  function renderShield(isBlocking, ruleCount) {
    shieldBadge.classList.toggle("active", isBlocking);
    shieldStateTag.classList.toggle("active", isBlocking);
    if (isBlocking) {
      shieldStatusText.textContent = "Shield Active";
      shieldStateTag.textContent = "Active";
      shieldDetails.textContent = `${ruleCount} site${ruleCount === 1 ? "" : "s"} blocked`;
    } else {
      const n = savedDomains.length;
      shieldStatusText.textContent = session && session.status === "paused" ? "Paused" : "Ready";
      shieldStateTag.textContent = "Off";
      shieldDetails.textContent = n > 0
        ? `${n} site${n === 1 ? "" : "s"} in your blocklist`
        : "No sites in your blocklist";
    }
  }

  function renderTick() {
    if (!session) return;
    const mode = session.mode || "focus";
    const remaining = remainingSeconds(session);
    const total = Math.max(Number(session.totalDuration) || durationForMode(mode), remaining, 1);
    const progress = Math.min(100, Math.max(0, Math.round(((total - remaining) / total) * 100)));

    countdownDigits.textContent = formatTime(remaining);
    progressFill.style.width = `${progress}%`;
    progressTrack.setAttribute("aria-valuenow", String(progress));

    let stateText;
    let live = false;
    if (session.status === "running") {
      if (remaining > 0) {
        stateText = mode === "focus" ? "In deep focus flow" : "Resting on a break";
        live = true;
      } else {
        stateText = "Session complete!";
      }
    } else {
      stateText = "Session paused";
    }
    if (countdownState.textContent !== stateText) countdownState.textContent = stateText;
    countdownState.classList.toggle("live", live);
  }

  function renderSession() {
    if (tickInterval) {
      clearInterval(tickInterval);
      tickInterval = null;
    }

    if (session) {
      const mode = session.mode || "focus";
      document.body.dataset.mode = mode;
      modeTag.textContent = mode === "focus" ? "Focus Sprint" : mode === "shortBreak" ? "Short Break" : "Long Break";

      const cycle = session.cycle || 1;
      const totalCycles = session.totalCycles || minutesSetting("longBreakCadence", 4);
      cycleTag.textContent = `Cycle ${cycle} of ${totalCycles}`;

      anchorText.textContent = session.anchor || "";
      show(anchorBox, Boolean(session.anchor));

      renderTick();
      if (session.status === "running") tickInterval = setInterval(renderTick, 1000);

      const isPaused = session.status === "paused";
      pauseResumeLabel.textContent = isPaused ? "Resume session" : "Pause session";
      show(pauseIcon, !isPaused);
      show(resumeIcon, isPaused);
      // A pause confirmation only makes sense while the sprint is still running
      if (session.status !== "running") show(pauseConfirm, false);
      show(pauseResumeBtn, pauseConfirm.hasAttribute("hidden"));
    } else {
      document.body.dataset.mode = "focus";
      modeTag.textContent = "Focus Sprint";
      cycleTag.textContent = `Cycle 1 of ${minutesSetting("longBreakCadence", 4)}`;
      show(anchorBox, false);
      countdownDigits.textContent = formatTime(durationForMode("focus"));
      countdownState.textContent = "Ready to start";
      countdownState.classList.remove("live");
      progressFill.style.width = "0%";
      progressTrack.setAttribute("aria-valuenow", "0");
      show(pauseResumeBtn, false);
      show(pauseConfirm, false);
    }
  }

  async function refresh() {
    const { isBlocking, ruleCount, theme } = await readState();
    document.body.dataset.theme = theme;
    brandLogo.src = theme === "light" ? "icons/logo-light.png" : "icons/logo-dark.png";
    brandLink.href = appOrigin;
    renderShield(isBlocking, ruleCount);
    renderSession();
    fitDetachedWindow();
  }

  // Coalesce bursts of storage changes into one re-render
  let refreshTimer = null;
  function scheduleRefresh() {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(refresh, 50);
  }

  // ---------- Pause / Resume (same flow as the new tab page) ----------

  async function syncSession(next, domains, label) {
    try {
      await chrome.runtime.sendMessage({
        type: "DND_SYNC_SESSION",
        requestId: `popup-${label}-${Date.now()}`,
        session: next,
        domains,
        redirectUrl: `${appOrigin}/blocked`,
        explicitAction: true,
      });
    } catch (err) {
      console.warn("[DND Extension Popup] Failed to update session:", err);
    }
    await refresh();
  }

  async function pauseSession() {
    if (!session || session.status !== "running" || busy) return;
    busy = true;
    const remaining = Math.max(1, remainingSeconds(session));
    const isStrict = platformSettings.strictBlocking === "STRICT";
    await syncSession(
      { ...session, status: "paused", secondsRemaining: remaining, endsAt: null },
      isStrict ? savedDomains : [],
      "pause"
    );
    busy = false;
  }

  async function resumeSession() {
    if (!session || session.status !== "paused" || busy) return;
    busy = true;
    const remaining = Math.max(1, Number(session.secondsRemaining) || durationForMode(session.mode || "focus"));
    await syncSession(
      { ...session, status: "running", secondsRemaining: remaining, endsAt: Date.now() + remaining * 1000 },
      savedDomains,
      "resume"
    );
    busy = false;
  }

  function closeConfirm() {
    show(pauseConfirm, false);
    show(pauseResumeBtn, Boolean(session));
    fitDetachedWindow();
    pauseResumeBtn.focus();
  }

  pauseResumeBtn.addEventListener("click", () => {
    if (!session) return;
    if (session.status === "paused") {
      resumeSession();
      return;
    }
    // Breaks pause straight away; a focus sprint asks first
    if ((session.mode || "focus") !== "focus") {
      pauseSession();
      return;
    }
    show(pauseResumeBtn, false);
    show(pauseConfirm, true);
    fitDetachedWindow();
    pauseConfirmNo.focus();
  });
  pauseConfirmNo.addEventListener("click", closeConfirm);
  pauseConfirmYes.addEventListener("click", async () => {
    show(pauseConfirm, false);
    await pauseSession();
    pauseResumeBtn.focus();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !pauseConfirm.hasAttribute("hidden")) {
      e.preventDefault();
      closeConfirm();
    }
  });

  // ---------- Open dashboard: focus an existing platform tab or open one ----------

  function platformTabPatterns() {
    const patterns = [`${appOrigin}/*`];
    try {
      const host = new URL(appOrigin).hostname;
      if (APP_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`))) {
        patterns.push("https://donotdistrb.com/*", "https://*.donotdistrb.com/*");
      }
    } catch {}
    return [...new Set(patterns)];
  }

  async function getNormalWindow() {
    try {
      return await chrome.windows.getLastFocused({ windowTypes: ["normal"] });
    } catch {
      return null;
    }
  }

  const openDashboard = async () => {
    try {
      const tabs = await chrome.tabs.query({ url: platformTabPatterns() });
      if (tabs.length > 0) {
        const normalWin = await getNormalWindow();
        // Prefer a tab in the user's current browser window, then the most recently used
        tabs.sort((a, b) => {
          const aHere = normalWin && a.windowId === normalWin.id ? 1 : 0;
          const bHere = normalWin && b.windowId === normalWin.id ? 1 : 0;
          if (aHere !== bHere) return bHere - aHere;
          return (b.lastAccessed || 0) - (a.lastAccessed || 0);
        });
        const tab = tabs[0];
        await chrome.tabs.update(tab.id, { active: true });
        await chrome.windows.update(tab.windowId, { focused: true });
      } else {
        const normalWin = await getNormalWindow();
        if (normalWin) {
          await chrome.tabs.create({ windowId: normalWin.id, url: appOrigin });
          await chrome.windows.update(normalWin.id, { focused: true });
        } else {
          await chrome.windows.create({ url: appOrigin, type: "normal", focused: true });
        }
      }
      // The detached mini window is meant to stay open
      if (!isDetached) window.close();
    } catch (err) {
      console.warn("[DND Extension Popup] Failed to open dashboard:", err);
      window.open(appOrigin, "_blank");
    }
  };

  openDashboardBtn.addEventListener("click", openDashboard);
  brandLink.addEventListener("click", (e) => {
    e.preventDefault();
    openDashboard();
  });

  // ---------- Pop-out: reuse an existing mini window instead of stacking new ones ----------

  if (isDetached) {
    show(popOutBtn, false);
  } else {
    popOutBtn.addEventListener("click", async () => {
      try {
        const popups = await chrome.windows.getAll({ populate: true, windowTypes: ["popup"] });
        const existing = popups.find((w) => (w.tabs || []).some((t) => t.url === DETACHED_URL));
        if (existing) {
          await chrome.windows.update(existing.id, { focused: true });
        } else {
          await chrome.windows.create({
            url: DETACHED_URL,
            type: "popup",
            width: 320,
            // Initial guess; the mini window resizes itself to fit its content
            height: Math.ceil(document.documentElement.scrollHeight + 40),
            focused: true,
          });
        }
        window.close();
      } catch (err) {
        console.warn("[DND Extension] Failed to pop out window:", err);
      }
    });
  }

  // ---------- Live updates ----------

  const WATCHED_KEYS = [
    "dnd_session",
    "dnd_blocking",
    "dnd_domains",
    "dnd_saved_domains",
    "dnd_app_origin",
    "dnd_platform_settings",
    "dnd_platform_theme",
  ];
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (WATCHED_KEYS.some((k) => k in changes)) scheduleRefresh();
  });

  if (window.matchMedia) {
    window.matchMedia("(prefers-color-scheme: light)").addEventListener?.("change", () => {
      if (platformSettings.theme === "SYSTEM") scheduleRefresh();
    });
  }

  // The detached window can sit in the background for a long time: resync when it regains focus
  window.addEventListener("focus", scheduleRefresh);

  await refresh();
});
