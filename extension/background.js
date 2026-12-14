/**
 * Do Not Disturb — Background Service Worker (Manifest V3)
 * Manages declarativeNetRequest dynamic rules and session timers.
 */

const RULE_BASE_ID = 1000;
const INTENT_RULE_BASE_ID = 2000;
const SESSION_ALARM = "dnd_session_expiry";
const INTENT_ALARM_PREFIX = "dnd_intent_pass_";
const PRODUCTION_ORIGIN = "https://www.donotdistrb.com";
const DEFAULT_REDIRECT = `${PRODUCTION_ORIGIN}/blocked`;

// State cache
let currentState = {
  isBlockingActive: false,
  activeSession: null,
  ruleCount: 0,
  blockedDomains: [],
  redirectUrl: DEFAULT_REDIRECT,
  appOrigin: PRODUCTION_ORIGIN,
  cognitiveLoad: {
    score: 0,
    level: "optimal",
    tabCount: 1,
    switchesLast5Min: 0,
    avgDwellSeconds: 60,
  },
  flowState: {
    state: "idle", // "deep_flow" | "focused" | "distracted" | "idle"
    streakSeconds: 0,
    keyEventsPerMin: 0,
    mouseMovesPerMin: 0,
    protectedAutomatically: false,
  },
};

// Cognitive & Flow telemetry buffers
let activeTabId = null;
let previousTabId = null;
let tabDwellStart = Date.now();
let tabSwitchTimestamps = [];
let tabDwellSamples = [];
let lastOverloadWarningAt = 0;
let lastFlowHeartbeatAt = 0;
let flowConsecutiveActiveIntervals = 0;
let suppressNextContextPenalty = false;

const FLOW_PROTECT_ALARM = "dnd_flow_protect_expiry";
const FLOW_PROTECT_MINUTES = 25;

// Hosts that belong to the Do Not Disturb web app. Anything else must never be
// treated as the app origin or used as a redirect target.
const APP_DOMAINS = ["donotdistrb.com", "do-not-disturb.vercel.app"];
const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

function isAppHost(hostname) {
  const host = String(hostname || "").toLowerCase();
  if (LOCAL_HOSTS.includes(host)) return true;
  return APP_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

function isAppUrl(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    // Hosted app must be served over HTTPS; plain HTTP is only allowed locally
    if (parsed.protocol === "http:" && !LOCAL_HOSTS.includes(parsed.hostname.toLowerCase())) {
      return false;
    }
    return isAppHost(parsed.hostname);
  } catch {
    return false;
  }
}

// Helper to record and persist active web app origin dynamically
async function recordActiveOrigin(urlOrOrigin) {
  if (!urlOrOrigin || typeof urlOrOrigin !== "string") return;
  // Content scripts run on every site; only the web app itself may set the origin
  if (!isAppUrl(urlOrOrigin)) return;
  try {
    const parsed = new URL(urlOrOrigin);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      const origin = parsed.origin;
      currentState.appOrigin = origin;
      const redirect = `${origin}/blocked`;
      if (!currentState.isBlockingActive || currentState.redirectUrl.includes("localhost")) {
        currentState.redirectUrl = redirect;
      }
      await chrome.storage.local.set({
        dnd_app_origin: origin,
        dnd_redirect: currentState.redirectUrl || redirect,
      });
    }
  } catch {}
}

// Initialize from storage on startup
async function init() {
  try {
    const data = await chrome.storage.local.get(["dnd_session", "dnd_blocking", "dnd_domains", "dnd_redirect", "dnd_app_origin"]);
    const session = data.dnd_session;
    const now = Date.now();
    const isRunning = session && session.status === "running" && session.endsAt && session.endsAt > now;

    // Repair values saved by older versions, which could record any site as the app origin
    if (data.dnd_app_origin && !isAppUrl(data.dnd_app_origin)) {
      data.dnd_app_origin = PRODUCTION_ORIGIN;
      await chrome.storage.local.set({ dnd_app_origin: PRODUCTION_ORIGIN });
    }
    if (data.dnd_redirect && !data.dnd_redirect.startsWith("chrome-extension:") && !isAppUrl(data.dnd_redirect)) {
      data.dnd_redirect = DEFAULT_REDIRECT;
      await chrome.storage.local.set({ dnd_redirect: DEFAULT_REDIRECT });
    }

    currentState.appOrigin = data.dnd_app_origin || PRODUCTION_ORIGIN;

    if (!isRunning) {
      currentState.redirectUrl = data.dnd_redirect || DEFAULT_REDIRECT;
      // Only purge if blocking was previously active or rules exist to avoid redundant startup I/O
      if (data && data.dnd_blocking) {
        console.log("[DND Extension] No running session active on init. Purging active blocking rules.");
        await clearBlockingRules();
      }
    } else {
      currentState.activeSession = session;
      currentState.isBlockingActive = true;
      currentState.blockedDomains = data.dnd_domains || [];
      currentState.redirectUrl = data.dnd_redirect || DEFAULT_REDIRECT;
      
      // Re-set alarm if still running
      const delayInMinutes = Math.max(0.05, (session.endsAt - now) / 60000);
      chrome.alarms.create(SESSION_ALARM, { delayInMinutes });
    }
  } catch (err) {
    console.error("[DND Extension] Initialization error:", err);
  }
}

// Clear all active blocking rules
async function clearBlockingRules() {
  try {
    // 1. Remove all dynamic rules
    const currentRules = await chrome.declarativeNetRequest.getDynamicRules();
    const ruleIdsToRemove = currentRules.map((r) => r.id);

    if (ruleIdsToRemove.length > 0) {
      await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: ruleIdsToRemove,
        addRules: [],
      });
    }

    // 2. Remove all session rules if supported
    if (chrome.declarativeNetRequest.getSessionRules) {
      try {
        const sessionRules = await chrome.declarativeNetRequest.getSessionRules();
        if (sessionRules && sessionRules.length > 0) {
          await chrome.declarativeNetRequest.updateSessionRules({
            removeRuleIds: sessionRules.map((r) => r.id),
          });
        }
      } catch {}
    }

    currentState.isBlockingActive = false;
    currentState.ruleCount = 0;
    currentState.activeSession = null;
    currentState.blockedDomains = [];

    await chrome.alarms.clear(SESSION_ALARM);
    await chrome.alarms.clear(FLOW_PROTECT_ALARM);
    await chrome.storage.local.set({
      dnd_blocking: false,
      dnd_session: null,
      dnd_domains: [],
    });

    console.log("[DND Extension] Blocking rules removed successfully.");
    return { success: true, count: 0 };
  } catch (err) {
    console.error("[DND Extension] Failed to clear rules:", err);
    return { success: false, error: err.message };
  }
}

function getSafeRedirectUrl(candidateUrl) {
  const fallback = chrome.runtime.getURL("blocked.html");
  if (!candidateUrl || typeof candidateUrl !== "string") return currentState.redirectUrl || fallback;
  try {
    const parsed = new URL(candidateUrl);
    // Allow extension internal page
    if (parsed.protocol === "chrome-extension:") {
      return candidateUrl;
    }
    // Only redirect to the web app's own /blocked page
    if (isAppUrl(candidateUrl) && parsed.pathname.startsWith("/blocked")) {
      return candidateUrl;
    }
    return currentState.redirectUrl || fallback;
  } catch {
    return currentState.redirectUrl || fallback;
  }
}

// Apply dynamic blocking rules based on domains list
async function applyBlockingRules(domains, redirectUrl = DEFAULT_REDIRECT) {
  try {
    // 1. Get existing rules to remove
    const existingRules = await chrome.declarativeNetRequest.getDynamicRules();
    const removeRuleIds = existingRules
      .filter((r) => r.id >= RULE_BASE_ID)
      .map((r) => r.id);

    // 2. Filter valid active domains
    const activeTargets = domains.filter((d) => d.enabled !== false && d.hostname);

    // 3. Construct new declarativeNetRequest rules
    const addRules = [];
    const destinationUrl = getSafeRedirectUrl(redirectUrl);

    activeTargets.forEach((target, index) => {
      const hostname = target.hostname.toLowerCase().trim().replace(/^www\./, "");
      const ruleId = RULE_BASE_ID + index;

      addRules.push({
        id: ruleId,
        priority: 1,
        action: {
          type: "redirect",
          redirect: {
            url: `${destinationUrl}?blocked=${encodeURIComponent(hostname)}`,
          },
        },
        condition: {
          urlFilter: `||${hostname}^`,
          resourceTypes: ["main_frame"],
        },
      });
    });

    // 4. Update dynamic rules atomically
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds,
      addRules,
    });

    // 5. Instantly deflect any currently open tabs matching blocked domains
    try {
      if (chrome.tabs && chrome.tabs.query && activeTargets.length > 0) {
        const tabs = await chrome.tabs.query({});
        for (const tab of tabs) {
          if (!tab.url || !tab.id) continue;
          try {
            const tabUrl = new URL(tab.url);
            if (tabUrl.protocol !== "http:" && tabUrl.protocol !== "https:") continue;
            const tabHost = tabUrl.hostname.toLowerCase().replace(/^www\./, "");
            
            // Never deflect app/internal hosts
            if (isAppHost(tabHost)) {
              continue;
            }

            const matched = activeTargets.find((target) => {
              const targetHost = target.hostname.toLowerCase().trim().replace(/^www\./, "");
              return tabHost === targetHost || tabHost.endsWith(`.${targetHost}`);
            });

            if (matched) {
              const deflectUrl = `${destinationUrl}?blocked=${encodeURIComponent(matched.hostname.replace(/^www\./, ""))}`;
              chrome.tabs.update(tab.id, { url: deflectUrl }).catch(() => {});
            }
          } catch {}
        }
      }
    } catch (tabErr) {
      console.warn("[DND Extension] Active tab deflection notice:", tabErr);
    }

    currentState.isBlockingActive = addRules.length > 0;
    currentState.ruleCount = addRules.length;
    currentState.blockedDomains = activeTargets.map((d) => d.hostname);
    currentState.redirectUrl = destinationUrl;

    await chrome.storage.local.set({
      dnd_blocking: currentState.isBlockingActive,
      dnd_domains: currentState.blockedDomains,
      dnd_redirect: destinationUrl,
    });

    console.log(`[DND Extension] Applied ${addRules.length} blocking rules.`);
    return { success: true, count: addRules.length };
  } catch (err) {
    console.error("[DND Extension] Failed to apply rules:", err);
    return { success: false, error: err.message, count: 0 };
  }
}

// Sync focus session from web app or new tab
async function syncSession(session, domains, redirectUrl, isExplicitAction = false) {
  const now = Date.now();
  const shouldBlock =
    session &&
    session.status === "running" &&
    (session.mode === "focus" || Boolean(session.blockDuringBreaks)) &&
    session.endsAt &&
    session.endsAt > now;

  if (Array.isArray(domains) && domains.length > 0) {
    await chrome.storage.local.set({ dnd_saved_domains: domains });
  }

  let effectiveDomains = Array.isArray(domains) && domains.length > 0 ? domains : [];
  if (shouldBlock && effectiveDomains.length === 0) {
    const stored = await chrome.storage.local.get(["dnd_saved_domains"]);
    if (Array.isArray(stored.dnd_saved_domains) && stored.dnd_saved_domains.length > 0) {
      effectiveDomains = stored.dnd_saved_domains;
    }
  }

  if (shouldBlock && effectiveDomains.length > 0) {
    currentState.activeSession = session;
    await chrome.storage.local.set({ dnd_session: session });

    const res = await applyBlockingRules(effectiveDomains, redirectUrl);

    // Set expiry alarm if endsAt is provided
    if (session.endsAt && session.endsAt > now) {
      const delayInMinutes = Math.max(0.05, (session.endsAt - now) / 60000);
      chrome.alarms.create(SESSION_ALARM, { delayInMinutes });
    }

    return {
      success: res.success,
      appliedRulesCount: res.count || 0,
    };
  } else if (session && (session.status === "running" || session.status === "paused")) {
    // Running without blocklist domains (or paused / on break): keep session state, lift blocking rules
    const existingRules = await chrome.declarativeNetRequest.getDynamicRules();
    const removeRuleIds = existingRules.map((r) => r.id);
    if (removeRuleIds.length > 0) {
      await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules: [] });
    }
    currentState.isBlockingActive = false;
    currentState.ruleCount = 0;
    currentState.blockedDomains = [];
    currentState.activeSession = session;

    await chrome.storage.local.set({
      dnd_blocking: false,
      dnd_domains: [],
      dnd_session: session,
    });

    if (session.status === "running" && session.endsAt && session.endsAt > now) {
      const delayInMinutes = Math.max(0.05, (session.endsAt - now) / 60000);
      chrome.alarms.create(SESSION_ALARM, { delayInMinutes });
    } else {
      await chrome.alarms.clear(SESSION_ALARM);
    }

    return {
      success: true,
      appliedRulesCount: 0,
    };
  } else {
    // Session stopped or idle -> unconditionally lift rules and clear session
    currentState.activeSession = session;
    await chrome.storage.local.set({ dnd_session: session });

    const res = await clearBlockingRules();
    return {
      success: res.success,
      appliedRulesCount: 0,
    };
  }
}

// Get current extension status
function getStatus() {
  return {
    type: "DND_STATUS_RESPONSE",
    version: chrome.runtime.getManifest().version,
    isInstalled: true,
    isBlockingActive: currentState.isBlockingActive,
    activeSession: currentState.activeSession,
    ruleCount: currentState.ruleCount,
    blockedDomains: currentState.blockedDomains,
    cognitiveLoad: currentState.cognitiveLoad,
    flowState: currentState.flowState,
  };
}

// Recompute Cognitive Load Score (0-100) from tab count, switch frequency, and dwell time
async function updateCognitiveLoad(notifyTabId = null) {
  try {
    const now = Date.now();
    tabSwitchTimestamps = tabSwitchTimestamps.filter((ts) => now - ts <= 5 * 60 * 1000);

    let tabCount = 1;
    if (chrome.tabs && chrome.tabs.query) {
      const tabs = await chrome.tabs.query({});
      tabCount = tabs.length;
    }

    const switchesLast5Min = tabSwitchTimestamps.length;
    const avgDwellSeconds =
      tabDwellSamples.length > 0
        ? Math.round(tabDwellSamples.reduce((a, b) => a + b, 0) / tabDwellSamples.length)
        : 60;

    const tabScore = Math.min(40, Math.max(0, (tabCount - 5) * 2.5));
    const switchScore = Math.min(40, switchesLast5Min * 3.5);
    const dwellPenalty =
      tabDwellSamples.length >= 3 && avgDwellSeconds < 20
        ? Math.min(20, (20 - avgDwellSeconds) * 1.2)
        : 0;

    const score = Math.min(100, Math.round(tabScore + switchScore + dwellPenalty));
    const level = score >= 70 ? "overload" : score >= 40 ? "elevated" : "optimal";

    currentState.cognitiveLoad = {
      score,
      level,
      tabCount,
      switchesLast5Min,
      avgDwellSeconds,
    };

    // Warn before overwhelm (5 min cooldown)
    if (score >= 75 && now - lastOverloadWarningAt > 5 * 60 * 1000) {
      lastOverloadWarningAt = now;
      if (notifyTabId && chrome.tabs && chrome.tabs.sendMessage) {
        chrome.tabs
          .sendMessage(notifyTabId, {
            type: "DND_COGNITIVE_OVERLOAD_WARNING",
            score,
            tabCount,
          })
          .catch(() => {});
      }
      if (chrome.notifications && chrome.notifications.create) {
        chrome.notifications.create(`dnd-overload-${now}`, {
          type: "basic",
          iconUrl: "icons/icon128.png",
          title: `Cognitive Load Warning (${score}/100)`,
          message: `${tabCount} open tabs and ${switchesLast5Min} recent switches. Consider closing unused tabs.`,
        });
      }
    }
  } catch {}
}

// Evaluate Flow State from typing/mouse cadence and idle state
async function handleActivityHeartbeat(message) {
  const now = Date.now();
  const keyEventsPerMin = Number(message.keyEventsPerMin || 0);
  const mouseMovesPerMin = Number(message.mouseMovesPerMin || 0);
  const isIdle = Boolean(message.isIdle);

  const switches = currentState.cognitiveLoad.switchesLast5Min || 0;

  if (isIdle) {
    flowConsecutiveActiveIntervals = 0;
    currentState.flowState = {
      state: "idle",
      streakSeconds: 0,
      keyEventsPerMin,
      mouseMovesPerMin,
      protectedAutomatically: false,
    };
    return;
  }

  const hasSteadyCadence = keyEventsPerMin >= 16 || mouseMovesPerMin >= 12;
  if (switches >= 10) {
    flowConsecutiveActiveIntervals = 0;
    currentState.flowState = {
      state: "distracted",
      streakSeconds: 0,
      keyEventsPerMin,
      mouseMovesPerMin,
      protectedAutomatically: false,
    };
    return;
  }

  if (hasSteadyCadence) {
    if (now - lastFlowHeartbeatAt < 35000) {
      flowConsecutiveActiveIntervals += 1;
    } else {
      flowConsecutiveActiveIntervals = 1;
    }
    lastFlowHeartbeatAt = now;
  }

  const streakSeconds = flowConsecutiveActiveIntervals * 15;
  const state = streakSeconds >= 180 ? "deep_flow" : "focused";

  let protectedAutomatically = currentState.flowState.protectedAutomatically;

  // Auto-protect deep flow state if not already blocking
  if (state === "deep_flow" && !currentState.isBlockingActive) {
    const stored = await chrome.storage.local.get(["dnd_saved_domains", "dnd_flow_protect_enabled"]);
    // Opt-in only: blocking without a focus session must be an explicit user choice
    const autoProtectEnabled = stored.dnd_flow_protect_enabled === true;
    const savedDomains = Array.isArray(stored.dnd_saved_domains) ? stored.dnd_saved_domains : [];

    if (autoProtectEnabled && savedDomains.length > 0) {
      await applyBlockingRules(savedDomains, currentState.redirectUrl);
      // No focus session owns these rules, so give them their own expiry
      chrome.alarms.create(FLOW_PROTECT_ALARM, { delayInMinutes: FLOW_PROTECT_MINUTES });
      protectedAutomatically = true;
      if (chrome.notifications && chrome.notifications.create) {
        chrome.notifications.create(`dnd-flow-${now}`, {
          type: "basic",
          iconUrl: "icons/icon128.png",
          title: "Deep Flow Detected",
          message: "Flow state protection enabled automatically to shield your focus.",
        });
      }
    }
  }

  currentState.flowState = {
    state,
    streakSeconds,
    keyEventsPerMin,
    mouseMovesPerMin,
    protectedAutomatically,
  };
}

// Grant temporary intent-based pass for a blocked domain
async function grantIntentPass(domain, reason, durationMinutes = 10) {
  const cleanDomain = String(domain || "").toLowerCase().trim().replace(/^www\./, "");
  if (!cleanDomain) return { success: false, error: "Invalid domain" };

  let hash = 0;
  for (let i = 0; i < cleanDomain.length; i++) {
    hash = (hash * 31 + cleanDomain.charCodeAt(i)) % 900;
  }
  const ruleId = INTENT_RULE_BASE_ID + hash;

  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [ruleId],
    addRules: [
      {
        id: ruleId,
        priority: 10,
        action: { type: "allow" },
        condition: {
          urlFilter: `||${cleanDomain}^`,
          resourceTypes: ["main_frame"],
        },
      },
    ],
  });

  const mins = Math.max(1, Math.min(60, Number(durationMinutes) || 10));
  chrome.alarms.create(`${INTENT_ALARM_PREFIX}${cleanDomain}::${ruleId}`, {
    delayInMinutes: mins,
  });

  return { success: true, ruleId, expiresInMinutes: mins, reason };
}

// Message handler dispatcher
async function handleMessage(message, sender) {
  if (!message || !message.type) return null;

  // Auto-record origin from sender if available
  const detectedUrl = message._senderUrl || (sender && sender.url) || null;
  if (detectedUrl) {
    recordActiveOrigin(detectedUrl);
  }

  switch (message.type) {
    case "DND_REGISTER_ORIGIN": {
      if (message.origin) {
        await recordActiveOrigin(message.origin);
      }
      return {
        type: "DND_ACK",
        requestId: message.requestId,
        success: true,
      };
    }

    case "DND_PING":
      return {
        type: "DND_PONG",
        requestId: message.requestId,
        version: chrome.runtime.getManifest().version,
      };

    case "DND_GET_STATUS":
      await updateCognitiveLoad();
      return {
        ...getStatus(),
        requestId: message.requestId,
      };

    case "DND_ACTIVITY_HEARTBEAT":
      await handleActivityHeartbeat(message);
      return {
        type: "DND_ACK",
        requestId: message.requestId,
        success: true,
      };

    case "DND_RETURN_TO_TAB": {
      if (message.tabId && chrome.tabs && chrome.tabs.update) {
        suppressNextContextPenalty = true;
        await chrome.tabs.update(message.tabId, { active: true }).catch(() => {});
      }
      return {
        type: "DND_ACK",
        requestId: message.requestId,
        success: true,
      };
    }

    case "DND_ALLOW_INTENT_PASS": {
      const passResult = await grantIntentPass(
        message.domain,
        message.reason,
        message.durationMinutes || 10
      );
      return {
        type: "DND_ACK",
        requestId: message.requestId,
        success: passResult.success,
        appliedRulesCount: passResult.success ? 1 : 0,
        error: passResult.error,
      };
    }

    case "DND_SYNC_SESSION": {
      const senderUrl = (message._senderUrl || sender.url || "").toLowerCase();
      // The /blocked deflection page must never alter active session blocking rules
      if (senderUrl.includes("/blocked")) {
        console.log("[DND Extension] Ignored sync session request originating from /blocked URL.");
        return {
          type: "DND_ACK",
          requestId: message.requestId,
          success: true,
          appliedRulesCount: currentState.ruleCount,
        };
      }

      if (message.redirectUrl) {
        recordActiveOrigin(message.redirectUrl);
      }

      const result = await syncSession(
        message.session,
        message.domains || [],
        message.redirectUrl || currentState.redirectUrl || DEFAULT_REDIRECT,
        Boolean(message.explicitAction)
      );
      return {
        type: "DND_ACK",
        requestId: message.requestId,
        success: result.success,
        appliedRulesCount: result.appliedRulesCount,
      };
    }

    case "DND_STOP_SESSION": {
      const result = await clearBlockingRules();
      return {
        type: "DND_ACK",
        requestId: message.requestId,
        success: result.success,
        appliedRulesCount: 0,
      };
    }

    case "DND_UPDATE_BLOCKLIST": {
      if (Array.isArray(message.domains)) {
        await chrome.storage.local.set({ dnd_saved_domains: message.domains });
      }
      if (currentState.isBlockingActive && message.domains) {
        const result = await applyBlockingRules(message.domains, currentState.redirectUrl);
        return {
          type: "DND_ACK",
          requestId: message.requestId,
          success: result.success,
          appliedRulesCount: result.count,
        };
      }
      return {
        type: "DND_ACK",
        requestId: message.requestId,
        success: true,
        appliedRulesCount: 0,
      };
    }

    case "DND_SYNC_SETTINGS": {
      const updates = {};
      if (message.settings && typeof message.settings === "object") {
        updates.dnd_platform_settings = message.settings;
      }
      if (message.theme === "light" || message.theme === "dark") {
        updates.dnd_platform_theme = message.theme;
      }
      if (message.gamification && typeof message.gamification === "object") {
        updates.dnd_platform_gamification = message.gamification;
      }
      if (message.syncProfile && typeof message.syncProfile === "object") {
        updates.dnd_platform_sync = message.syncProfile;
      }
      if (Array.isArray(message.shortcuts)) {
        updates.dnd_platform_shortcuts = message.shortcuts;
      }
      if (typeof message.shortcutsEnabled === "boolean") {
        updates.dnd_shortcuts_enabled = message.shortcutsEnabled;
      }
      if (Array.isArray(message.domains)) {
        updates.dnd_saved_domains = message.domains;
      }

      if (message.focusGoal && typeof message.focusGoal === "object") {
        const stored = await chrome.storage.local.get(["dnd_newtab_focus"]);
        const existing = stored.dnd_newtab_focus;
        const incomingUpdatedAt = Number(message.focusGoal.updatedAt || 0);
        const existingUpdatedAt = Number(existing?.updatedAt || 0);
        if (!existing || incomingUpdatedAt >= existingUpdatedAt) {
          const d = new Date();
          const todayKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
          const nextText = typeof message.focusGoal.text === "string" ? message.focusGoal.text : "";
          const nextCompleted = Boolean(message.focusGoal.completed);
          if (
            !existing ||
            existing.text !== nextText ||
            Boolean(existing.completed) !== nextCompleted ||
            incomingUpdatedAt > existingUpdatedAt
          ) {
            updates.dnd_newtab_focus = {
              date: todayKey,
              text: nextText,
              completed: nextCompleted,
              updatedAt: incomingUpdatedAt || Date.now(),
            };
          }
        }
      }

      if (Array.isArray(message.milestones)) {
        const storedMs = await chrome.storage.local.get(["dnd_session_milestones_updated_at"]);
        const incomingMsUpdatedAt = Number(message.milestonesUpdatedAt || 0);
        const existingMsUpdatedAt = Number(storedMs.dnd_session_milestones_updated_at || 0);
        if (!existingMsUpdatedAt || incomingMsUpdatedAt >= existingMsUpdatedAt) {
          updates.dnd_session_milestones = message.milestones;
          updates.dnd_session_milestones_updated_at = incomingMsUpdatedAt || Date.now();
        }
      }

      if (Object.keys(updates).length > 0) {
        await chrome.storage.local.set(updates);
      }
      return {
        type: "DND_ACK",
        requestId: message.requestId,
        success: true,
        appliedRulesCount: 0,
      };
    }

    default:
      return null;
  }
}

// Listen to messages from content script or popup
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender)
    .then((res) => {
      sendResponse(res || { success: true, appliedRulesCount: 0 });
    })
    .catch((err) => {
      console.error("[DND Extension] Error handling message:", err);
      sendResponse({ success: false, error: err ? err.message : "Internal extension error" });
    });
  return true; // Keep channel open for async response
});

// Listen to external messages from web application (externally_connectable)
chrome.runtime.onMessageExternal.addListener((message, sender, sendResponse) => {
  console.log("[DND Extension] Received external message from:", sender.url, message);
  handleMessage(message, sender)
    .then((res) => {
      sendResponse(res || { success: true, appliedRulesCount: 0 });
    })
    .catch((err) => {
      console.error("[DND Extension] Error handling external message:", err);
      sendResponse({ success: false, error: err ? err.message : "Internal extension error" });
    });
  return true;
});

// Alarms listener for session expiry & intent pass expiry
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === SESSION_ALARM) {
    console.log("[DND Extension] Focus session timer reached 0:00. Automatically unblocking.");
    await clearBlockingRules();
  } else if (alarm.name === FLOW_PROTECT_ALARM) {
    // Only lift auto-protection if a real focus session hasn't taken over the rules
    if (!currentState.activeSession || currentState.activeSession.status !== "running") {
      await clearBlockingRules();
      currentState.flowState.protectedAutomatically = false;
    }
  } else if (alarm.name.startsWith(INTENT_ALARM_PREFIX)) {
    const parts = alarm.name.split("::");
    const ruleId = Number(parts[1]);
    if (!Number.isNaN(ruleId)) {
      await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: [ruleId],
        addRules: [],
      }).catch(() => {});
    }
  }
});

// Tab tracking for Cognitive Load Scoring & Context Switching Penalty Timer
if (chrome.tabs) {
  chrome.tabs.onActivated.addListener(async (activeInfo) => {
    const now = Date.now();
    const dwellSecs = Math.round((now - tabDwellStart) / 1000);
    if (activeTabId !== null && dwellSecs > 0) {
      tabDwellSamples.push(dwellSecs);
      if (tabDwellSamples.length > 10) tabDwellSamples.shift();
    }

    previousTabId = activeTabId;
    activeTabId = activeInfo.tabId;
    tabDwellStart = now;
    tabSwitchTimestamps.push(now);

    await updateCognitiveLoad(activeInfo.tabId);

    // Context Switching Penalty Timer during active focus session
    if (suppressNextContextPenalty) {
      suppressNextContextPenalty = false;
      return;
    }

    if (
      currentState.isBlockingActive &&
      currentState.activeSession &&
      currentState.activeSession.mode === "focus" &&
      previousTabId &&
      previousTabId !== activeInfo.tabId
    ) {
      try {
        const stored = await chrome.storage.local.get(["dnd_context_penalty_enabled"]);
        if (stored.dnd_context_penalty_enabled === false) return;

        const tab = await chrome.tabs.get(activeInfo.tabId);
        const url = (tab && tab.url) || "";
        if (
          url.startsWith("http://") ||
          url.startsWith("https://")
        ) {
          const parsed = new URL(url);
          if (!isAppHost(parsed.hostname)) {
            chrome.tabs
              .sendMessage(activeInfo.tabId, {
                type: "DND_SHOW_CONTEXT_PENALTY",
                previousTabId,
                recoveryMinutes: 12,
              })
              .catch(() => {});
          }
        }
      } catch {}
    }
  });

  chrome.tabs.onCreated.addListener(() => updateCognitiveLoad());
  chrome.tabs.onRemoved.addListener(() => updateCognitiveLoad());
}

// Browser startup listener
chrome.runtime.onStartup.addListener(() => {
  init();
});

// Installed / Updated listener
chrome.runtime.onInstalled.addListener(() => {
  init();
});

// Run init immediately
init();
