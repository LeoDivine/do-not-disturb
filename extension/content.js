/**
 * Do Not Disturb — Content Script
 * Injected into approved origins (e.g. localhost:3000)
 * Acts as a bidirectional bridge between the web application and the background extension.
 */

(() => {
  // 1. Mark presence in DOM
  document.documentElement.dataset.dndExtensionInstalled = "true";
  document.documentElement.dataset.dndExtensionVersion = "1.0.0";
  document.documentElement.setAttribute("data-dnd-extension-installed", "true");
  document.documentElement.setAttribute("data-dnd-extension-version", "1.0.0");
  try {
    sessionStorage.setItem("dnd_extension_installed", "true");
  } catch {}
  window.dispatchEvent(new CustomEvent("dnd-extension-ready", { detail: { version: "1.0.0" } }));

  // Register current origin with background worker immediately
  try {
    if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.sendMessage) {
      chrome.runtime.sendMessage({
        type: "DND_REGISTER_ORIGIN",
        origin: window.location.origin,
      });
    }
  } catch {}

  let isCleanedUp = false;

  const cleanupExtensionPresence = () => {
    if (isCleanedUp) return;
    isCleanedUp = true;

    try {
      delete document.documentElement.dataset.dndExtensionInstalled;
      delete document.documentElement.dataset.dndExtensionVersion;
      document.documentElement.removeAttribute("data-dnd-extension-installed");
      document.documentElement.removeAttribute("data-dnd-extension-version");
    } catch {}

    try {
      sessionStorage.removeItem("dnd_extension_installed");
    } catch {}

    try {
      window.dispatchEvent(new CustomEvent("dnd-extension-uninstalled"));
      window.postMessage(
        {
          source: "dnd-extension",
          type: "DND_EXTENSION_UNINSTALLED",
        },
        window.location.origin
      );
    } catch {}
  };

  const isExtensionAlive = () => {
    if (isCleanedUp) return false;
    try {
      if (typeof chrome === "undefined" || !chrome.runtime || !chrome.runtime.id) {
        cleanupExtensionPresence();
        return false;
      }
      return true;
    } catch {
      cleanupExtensionPresence();
      return false;
    }
  };

  // Heartbeat to detect uninstallation/invalidation without waiting for user action
  const healthInterval = setInterval(() => {
    if (!isExtensionAlive()) {
      clearInterval(healthInterval);
    }
  }, 2000);

  window.addEventListener("focus", () => {
    isExtensionAlive();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      isExtensionAlive();
    }
  });

  // 2. Listen for messages from the web page
  window.addEventListener("message", (event) => {
    // Only accept messages from same window and tagged for this bridge
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.source !== "dnd-web-app" || !data.payload) return;

    // Check if extension was uninstalled or context invalidated
    if (!isExtensionAlive()) {
      window.postMessage(
        {
          source: "dnd-extension",
          requestId: data.payload.requestId,
          response: { error: "Extension context invalidated (uninstalled or disabled)" },
        },
        window.location.origin
      );
      return;
    }

    // Fast reply for PING directly from content script
    if (data.payload.type === "DND_PING") {
      window.postMessage(
        {
          source: "dnd-extension",
          requestId: data.payload.requestId,
          response: {
            type: "DND_PONG",
            requestId: data.payload.requestId,
            version: "1.0.0",
          },
        },
        window.location.origin
      );
      return;
    }

    // Guard: Prevent the /blocked page from accidentally starting, updating, or clearing session rules via background sync
    if (window.location.pathname.startsWith("/blocked") && data.payload.type === "DND_SYNC_SESSION") {
      console.log("[DND Extension] Content bridge: ignored sync request originating from /blocked page.");
      window.postMessage(
        {
          source: "dnd-extension",
          requestId: data.payload.requestId,
          response: { type: "DND_ACK", requestId: data.payload.requestId, success: true, appliedRulesCount: 0 },
        },
        window.location.origin
      );
      return;
    }

    const payloadWithOrigin = {
      ...data.payload,
      _senderUrl: window.location.href,
    };

    // Forward to background service worker
    try {
      chrome.runtime.sendMessage(payloadWithOrigin, (response) => {
        const lastError = chrome.runtime.lastError;
        if (lastError) {
          const errMsg = lastError.message || "";
          // Only truly fatal context invalidations should clean up presence
          if (errMsg.includes("invalidated")) {
            cleanupExtensionPresence();
          }

          // If background worker was dormant during status check, still acknowledge presence!
          if (data.payload.type === "DND_GET_STATUS") {
            window.postMessage(
              {
                source: "dnd-extension",
                requestId: data.payload.requestId,
                response: {
                  type: "DND_STATUS_RESPONSE",
                  version: "1.0.0",
                  isInstalled: true,
                  isBlockingActive: false,
                  ruleCount: 0,
                  blockedDomains: [],
                  dormant: true,
                },
              },
              window.location.origin
            );
            return;
          }
        }

        // Reply back to web app
        window.postMessage(
          {
            source: "dnd-extension",
            requestId: data.payload.requestId,
            response: lastError ? { error: lastError.message } : response,
          },
          window.location.origin
        );
      });
    } catch (err) {
      if (String(err?.message || "").includes("invalidated")) {
        cleanupExtensionPresence();
      }
      window.postMessage(
        {
          source: "dnd-extension",
          requestId: data.payload.requestId,
          response: { error: err.message },
        },
        window.location.origin
      );
    }
  });

  // 3. Sync platform settings, theme, gamification level, and user sync state to extension storage
  const syncPlatformSettingsToExtension = () => {
    if (!isExtensionAlive()) return;
    try {
      const rawSettings = localStorage.getItem("dnd_user_settings");
      const rawTheme = localStorage.getItem("dnd-theme");
      const rawGamification = localStorage.getItem("dnd_gamification_v1");
      const rawSyncProfile = localStorage.getItem("dnd_sync_profile");
      const rawShortcuts = localStorage.getItem("dnd_shortcuts");
      const rawShortcutsEnabled = localStorage.getItem("dnd-shortcuts-enabled");
      const rawBlocklist = localStorage.getItem("dnd_blocklist_endpoints");
      const rawAnchor = localStorage.getItem("dnd_primary_anchor");
      const rawAnchorCompleted = localStorage.getItem("dnd_primary_anchor_completed");
      const rawAnchorUpdatedAt = localStorage.getItem("dnd_primary_anchor_updated_at");
      const rawMilestones = localStorage.getItem("dnd_session_milestones");
      const rawMilestonesUpdatedAt = localStorage.getItem("dnd_session_milestones_updated_at");
      const parsedSettings = rawSettings ? JSON.parse(rawSettings) : null;
      const parsedGamification = rawGamification ? JSON.parse(rawGamification) : null;
      const parsedSyncProfile = rawSyncProfile ? JSON.parse(rawSyncProfile) : null;
      const parsedShortcuts = rawShortcuts ? JSON.parse(rawShortcuts) : null;
      const parsedBlocklist = rawBlocklist ? JSON.parse(rawBlocklist) : null;
      const parsedMilestones = rawMilestones ? JSON.parse(rawMilestones) : null;
      const focusGoal =
        rawAnchor !== null || rawAnchorUpdatedAt !== null
          ? {
              text: rawAnchor || "",
              completed: rawAnchorCompleted === "true",
              updatedAt: Number(rawAnchorUpdatedAt) || 0,
            }
          : null;
      const activeDomains = Array.isArray(parsedBlocklist)
        ? parsedBlocklist
            .filter((e) => e && e.active && e.domain)
            .map((e) => ({
              id: e.id,
              hostname: e.domain,
              includeSubdomains: e.includeSubdomains !== false,
              category: e.category,
              enabled: true,
            }))
        : null;

      if (
        parsedSettings ||
        rawTheme ||
        parsedGamification ||
        parsedSyncProfile ||
        parsedShortcuts ||
        rawShortcutsEnabled !== null ||
        activeDomains ||
        focusGoal ||
        Array.isArray(parsedMilestones)
      ) {
        chrome.runtime.sendMessage({
          type: "DND_SYNC_SETTINGS",
          settings: parsedSettings,
          theme: rawTheme || null,
          gamification: parsedGamification,
          syncProfile: parsedSyncProfile,
          shortcuts: parsedShortcuts,
          shortcutsEnabled: rawShortcutsEnabled !== "false",
          domains: activeDomains,
          focusGoal,
          milestones: Array.isArray(parsedMilestones) ? parsedMilestones : null,
          milestonesUpdatedAt: Number(rawMilestonesUpdatedAt) || 0,
        });
      }
    } catch {}
  };

  // Reconcile extension-side focus goal & milestones with web app on startup
  const pullFocusStateFromExtension = () => {
    if (!isExtensionAlive()) return;
    try {
      if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
        chrome.storage.local.get(
          ["dnd_newtab_focus", "dnd_session_milestones", "dnd_session_milestones_updated_at"],
          (res) => {
            if (!res) return;
            const localAnchorUpdatedAt = Number(localStorage.getItem("dnd_primary_anchor_updated_at") || 0);
            const extFocus = res.dnd_newtab_focus;
            if (
              extFocus &&
              typeof extFocus === "object" &&
              typeof extFocus.updatedAt === "number" &&
              extFocus.updatedAt > localAnchorUpdatedAt
            ) {
              const nextText = extFocus.text || "";
              const nextCompleted = Boolean(extFocus.completed);
              try {
                localStorage.setItem("dnd_primary_anchor", nextText);
                localStorage.setItem("dnd_primary_anchor_completed", String(nextCompleted));
                localStorage.setItem("dnd_primary_anchor_updated_at", String(extFocus.updatedAt));
              } catch {}
              window.postMessage(
                {
                  source: "dnd-extension",
                  type: "DND_FOCUS_GOAL_UPDATED",
                  focusGoal: {
                    text: nextText,
                    completed: nextCompleted,
                    updatedAt: extFocus.updatedAt,
                  },
                },
                window.location.origin
              );
            }

            const localMsUpdatedAt = Number(localStorage.getItem("dnd_session_milestones_updated_at") || 0);
            const extMsUpdatedAt = Number(res.dnd_session_milestones_updated_at || 0);
            if (Array.isArray(res.dnd_session_milestones) && extMsUpdatedAt > localMsUpdatedAt) {
              const firstActive =
                res.dnd_session_milestones.find((m) => !m.completed)?.text ||
                res.dnd_session_milestones[0]?.text ||
                "";
              try {
                localStorage.setItem("dnd_session_milestones", JSON.stringify(res.dnd_session_milestones));
                localStorage.setItem("dnd_session_milestones_updated_at", String(extMsUpdatedAt));
                localStorage.setItem("dnd_session_intent", firstActive);
              } catch {}
              window.postMessage(
                {
                  source: "dnd-extension",
                  type: "DND_MILESTONES_UPDATED",
                  milestones: res.dnd_session_milestones,
                  updatedAt: extMsUpdatedAt,
                },
                window.location.origin
              );
            }
          }
        );
      }
    } catch {}
  };

  syncPlatformSettingsToExtension();
  pullFocusStateFromExtension();
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", pullFocusStateFromExtension, { once: true });
  }

  window.addEventListener("dnd-settings-updated", syncPlatformSettingsToExtension);
  window.addEventListener("dnd-gamification-updated", syncPlatformSettingsToExtension);
  window.addEventListener("dnd-sync-state-updated", syncPlatformSettingsToExtension);
  window.addEventListener("dnd-shortcuts-updated", syncPlatformSettingsToExtension);
  window.addEventListener("dnd-anchor-updated", syncPlatformSettingsToExtension);
  window.addEventListener("dnd-milestones-updated", syncPlatformSettingsToExtension);

  window.addEventListener("storage", (e) => {
    if (
      e.key === "dnd_user_settings" ||
      e.key === "dnd-theme" ||
      e.key === "dnd_gamification_v1" ||
      e.key === "dnd_sync_profile" ||
      e.key === "dnd_shortcuts" ||
      e.key === "dnd-shortcuts-enabled" ||
      e.key === "dnd_blocklist_endpoints" ||
      e.key === "dnd_primary_anchor" ||
      e.key === "dnd_primary_anchor_completed" ||
      e.key === "dnd_primary_anchor_updated_at" ||
      e.key === "dnd_session_milestones" ||
      e.key === "dnd_session_milestones_updated_at"
    ) {
      syncPlatformSettingsToExtension();
    }
  });

  // 4. Push extension session, focus goal & milestones changes back to web app
  try {
    if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== "local" || isCleanedUp) return;
        if (changes.dnd_session) {
          window.postMessage(
            {
              source: "dnd-extension",
              type: "DND_SESSION_UPDATED",
              session: changes.dnd_session.newValue || null,
            },
            window.location.origin
          );
        }
        if (changes.dnd_newtab_focus) {
          const val = changes.dnd_newtab_focus.newValue;
          window.postMessage(
            {
              source: "dnd-extension",
              type: "DND_FOCUS_GOAL_UPDATED",
              focusGoal: val
                ? {
                    text: val.text || "",
                    completed: Boolean(val.completed),
                    updatedAt: typeof val.updatedAt === "number" ? val.updatedAt : Date.now(),
                  }
                : { text: "", completed: false, updatedAt: Date.now() },
            },
            window.location.origin
          );
        }
        if (changes.dnd_session_milestones) {
          const nextMilestones = Array.isArray(changes.dnd_session_milestones.newValue)
            ? changes.dnd_session_milestones.newValue
            : [];
          const nextUpdatedAt = changes.dnd_session_milestones_updated_at
            ? Number(changes.dnd_session_milestones_updated_at.newValue || Date.now())
            : Date.now();
          window.postMessage(
            {
              source: "dnd-extension",
              type: "DND_MILESTONES_UPDATED",
              milestones: nextMilestones,
              updatedAt: nextUpdatedAt,
            },
            window.location.origin
          );
        }
        if (changes.dnd_platform_sync) {
          const prevUser = changes.dnd_platform_sync.oldValue?.user;
          const nextUser = changes.dnd_platform_sync.newValue?.user;
          if (prevUser && !nextUser && changes.dnd_platform_sync.newValue?.explicitLogout === true) {
            window.postMessage(
              {
                source: "dnd-extension",
                type: "DND_AUTH_LOGOUT",
                clearLocalDevice: Boolean(changes.dnd_platform_sync.newValue?.clearLocalDevice),
              },
              window.location.origin
            );
          }
        }
      });
    }
  } catch {}

  console.log("[DND Extension] Content bridge active on", window.location.origin);
})();
