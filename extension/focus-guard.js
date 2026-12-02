/**
 * Do Not Disturb — Focus Guard Content Script (<all_urls>)
 * 1. Privacy-preserving Flow State telemetry (cadence & idle only; never key values).
 * 2. Context Switching Penalty Timer (5s "Are you sure?" overlay mid-session).
 * 3. Cognitive Load overload warning toast.
 */
(() => {
  if (window.__dndFocusGuardLoaded) return;
  window.__dndFocusGuardLoaded = true;

  // Skip extension internal pages
  if (
    window.location.protocol === "chrome-extension:" ||
    window.location.protocol === "about:"
  ) {
    return;
  }

  // 1. Privacy-preserving activity cadence tracking
  let keyCount = 0;
  let mouseCount = 0;
  let lastMouseSample = 0;
  let lastActivityAt = Date.now();

  window.addEventListener(
    "keydown",
    () => {
      keyCount += 1;
      lastActivityAt = Date.now();
    },
    { passive: true, capture: true }
  );

  window.addEventListener(
    "mousemove",
    () => {
      const now = Date.now();
      if (now - lastMouseSample > 500) {
        mouseCount += 1;
        lastMouseSample = now;
      }
      lastActivityAt = now;
    },
    { passive: true, capture: true }
  );

  // Report cadence every 15 seconds while tab is visible
  setInterval(() => {
    if (document.visibilityState !== "visible") return;
    if (typeof chrome === "undefined" || !chrome.runtime || !chrome.runtime.id) return;

    const now = Date.now();
    const isIdle = now - lastActivityAt > 45000;
    const payload = {
      type: "DND_ACTIVITY_HEARTBEAT",
      keyEventsPerMin: keyCount * 4,
      mouseMovesPerMin: mouseCount * 4,
      isIdle,
    };

    keyCount = 0;
    mouseCount = 0;

    try {
      chrome.runtime.sendMessage(payload, () => {
        void chrome.runtime.lastError;
      });
    } catch {}
  }, 15000);

  // 2. Context Switching Penalty Timer Overlay (Shadow DOM)
  let penaltyOverlayHost = null;
  let penaltyInterval = null;

  function removePenaltyOverlay() {
    if (penaltyInterval) {
      clearInterval(penaltyInterval);
      penaltyInterval = null;
    }
    if (penaltyOverlayHost && penaltyOverlayHost.parentNode) {
      penaltyOverlayHost.parentNode.removeChild(penaltyOverlayHost);
      penaltyOverlayHost = null;
    }
  }

  function showContextPenaltyOverlay(previousTabId, recoveryMinutes = 12) {
    removePenaltyOverlay();

    const host = document.createElement("div");
    host.id = "dnd-context-penalty-host";
    host.style.cssText =
      "position:fixed;inset:0;z-index:2147483647;pointer-events:auto;";
    const shadow = host.attachShadow({ mode: "closed" });

    let secondsLeft = 5;

    shadow.innerHTML = `
      <style>
        .backdrop {
          position: fixed;
          inset: 0;
          background: rgba(11, 15, 23, 0.86);
          backdrop-filter: blur(10px);
          display: flex;
          align-items: center;
          justify-content: center;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          color: #f1f5f9;
          padding: 20px;
          animation: fadeIn 180ms ease-out;
        }
        @keyframes fadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        .card {
          max-width: 440px;
          width: 100%;
          background: #101620;
          border: 1px solid rgba(100, 255, 218, 0.25);
          border-radius: 18px;
          padding: 28px;
          box-shadow: 0 24px 64px rgba(0, 0, 0, 0.55);
          text-align: center;
        }
        .badge {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          font-size: 11px;
          font-weight: 700;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: #fb923c;
          background: rgba(251, 146, 60, 0.12);
          border: 1px solid rgba(251, 146, 60, 0.3);
          padding: 5px 12px;
          border-radius: 999px;
          margin-bottom: 16px;
        }
        h2 {
          font-size: 20px;
          font-weight: 700;
          margin: 0 0 10px;
          color: #ffffff;
        }
        p {
          font-size: 14px;
          line-height: 1.55;
          color: #94a3b8;
          margin: 0 0 20px;
        }
        .cost {
          color: #f8fafc;
          font-weight: 600;
        }
        .countdown-ring {
          width: 64px;
          height: 64px;
          border-radius: 999px;
          border: 3px solid rgba(100, 255, 218, 0.25);
          border-top-color: #64ffda;
          display: flex;
          align-items: center;
          justify-content: center;
          margin: 0 auto 22px;
          font-size: 22px;
          font-weight: 700;
          color: #64ffda;
        }
        .actions {
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
        .btn-primary {
          background: #64ffda;
          color: #0b0f17;
          border: none;
          border-radius: 10px;
          padding: 12px 18px;
          font-size: 14px;
          font-weight: 700;
          cursor: pointer;
          transition: opacity 150ms;
        }
        .btn-primary:hover {
          opacity: 0.92;
        }
        .btn-secondary {
          background: transparent;
          color: #94a3b8;
          border: 1px solid rgba(255, 255, 255, 0.14);
          border-radius: 10px;
          padding: 10px 18px;
          font-size: 13px;
          font-weight: 600;
          cursor: not-allowed;
          opacity: 0.6;
          transition: all 150ms;
        }
        .btn-secondary.ready {
          color: #f1f5f9;
          cursor: pointer;
          opacity: 1;
          border-color: rgba(255, 255, 255, 0.28);
        }
      </style>
      <div class="backdrop">
        <div class="card">
          <div class="badge">Quick Check-In</div>
          <h2>Sure you want to leave this task?</h2>
          <p>
            Jumping between tabs mid-session breaks your flow and takes
            <span class="cost">~${recoveryMinutes} minutes</span> to fully refocus.
          </p>
          <div class="countdown-ring" id="dndTimerDigits">${secondsLeft}</div>
          <div class="actions">
            <button class="btn-primary" id="dndReturnBtn">Go Back to My Task</button>
            <button class="btn-secondary" id="dndProceedBtn" disabled>
              Switch anyway (${secondsLeft}s)
            </button>
          </div>
        </div>
      </div>
    `;

    (document.body || document.documentElement).appendChild(host);
    penaltyOverlayHost = host;

    const digitsEl = shadow.getElementById("dndTimerDigits");
    const returnBtn = shadow.getElementById("dndReturnBtn");
    const proceedBtn = shadow.getElementById("dndProceedBtn");

    returnBtn.addEventListener("click", () => {
      removePenaltyOverlay();
      if (previousTabId) {
        try {
          chrome.runtime.sendMessage({
            type: "DND_RETURN_TO_TAB",
            tabId: previousTabId,
          });
        } catch {}
      }
    });

    proceedBtn.addEventListener("click", () => {
      if (secondsLeft <= 0) {
        removePenaltyOverlay();
      }
    });

    penaltyInterval = setInterval(() => {
      secondsLeft -= 1;
      if (secondsLeft <= 0) {
        clearInterval(penaltyInterval);
        penaltyInterval = null;
        if (digitsEl) digitsEl.textContent = "0";
        if (proceedBtn) {
          proceedBtn.disabled = false;
          proceedBtn.classList.add("ready");
          proceedBtn.textContent = "Proceed to this tab";
        }
      } else {
        if (digitsEl) digitsEl.textContent = String(secondsLeft);
        if (proceedBtn) proceedBtn.textContent = `Proceed anyway (${secondsLeft}s)`;
      }
    }, 1000);
  }

  // 3. Cognitive Overload Warning Toast
  function showCognitiveOverloadToast(score, tabCount) {
    const existing = document.getElementById("dnd-cognitive-toast-host");
    if (existing) existing.remove();

    const host = document.createElement("div");
    host.id = "dnd-cognitive-toast-host";
    host.style.cssText =
      "position:fixed;top:16px;right:16px;z-index:2147483646;pointer-events:auto;";
    const shadow = host.attachShadow({ mode: "closed" });

    shadow.innerHTML = `
      <style>
        .toast {
          background: #101620;
          color: #f1f5f9;
          border: 1px solid rgba(251, 146, 60, 0.45);
          border-radius: 12px;
          padding: 12px 16px;
          max-width: 320px;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          box-shadow: 0 12px 32px rgba(0,0,0,0.4);
          display: flex;
          align-items: flex-start;
          gap: 10px;
          font-size: 12.5px;
          line-height: 1.45;
        }
        .dot {
          width: 8px;
          height: 8px;
          border-radius: 999px;
          background: #fb923c;
          margin-top: 5px;
          flex-shrink: 0;
        }
        .title {
          font-weight: 700;
          color: #ffffff;
          margin-bottom: 2px;
        }
        .close {
          background: none;
          border: none;
          color: #94a3b8;
          cursor: pointer;
          font-size: 15px;
          padding: 0 4px;
        }
      </style>
      <div class="toast">
        <span class="dot"></span>
        <div>
          <div class="title">Lots Going On (${score}/100)</div>
          <div>You have ${tabCount} tabs open and are switching fast. Closing a few tabs can help clear your head.</div>
        </div>
        <button class="close" id="dndCloseToast">&times;</button>
      </div>
    `;

    (document.body || document.documentElement).appendChild(host);
    shadow.getElementById("dndCloseToast").addEventListener("click", () => host.remove());
    setTimeout(() => {
      if (host.parentNode) host.remove();
    }, 8000);
  }

  // Listen for background worker commands
  if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((message) => {
      if (!message || !message.type) return;
      if (message.type === "DND_SHOW_CONTEXT_PENALTY") {
        showContextPenaltyOverlay(message.previousTabId, message.recoveryMinutes || 12);
      } else if (message.type === "DND_COGNITIVE_OVERLOAD_WARNING") {
        showCognitiveOverloadToast(message.score, message.tabCount);
      }
    });
  }
})();
