# Clean New Tab & Focus Sync Guide

The **Clean New Tab** (`extension/newtab.html` & `extension/newtab.js`) transforms every new browser tab into a calm, Momentum-style focus workspace that stays continuously synchronized with the Do Not Disturb web app, background service worker, and PostgreSQL cloud account.

---

## 1. Clean New Tab Features

Registered via `"chrome_url_overrides": { "newtab": "newtab.html" }` in `extension/manifest.json`:

- **Live Clock & Greeting**: Displays the current time (12h or 24h toggleable), date, and personalized time-of-day greeting.
- **Classical Timer Ring & Direct Controls**:
  - When idle, displays your configured focus duration and a **Start Focus** button.
  - When a session is running or paused, switches to a circular SVG progress ring with mode badge, countdown digits, cycle indicator, **Pause / Resume**, and **Stop** controls.
  - Starting or stopping a session from the New Tab sends `DND_SYNC_SESSION` / `DND_STOP_SESSION` directly to `extension/background.js`, activating `declarativeNetRequest` website blocking using `dnd_saved_domains` even if no web app tab is open.
- **Primary Focus Anchor & Session Milestones**:
  - Set a single **Primary Focus Anchor** (`dnd_primary_anchor`) with a completion checkbox (`dnd_primary_anchor_completed`).
  - Expand the **Session Milestones** popover (`dnd_session_milestones`) to add, check off, or remove sub-tasks for your current sprint.
- **Account & Flow XP Left Rail**:
  - Displays your signed-in profile, current Flow Level, XP progress bar, and manual cloud sync trigger.
  - Includes a two-option **Sign Out** modal (**Sign out & Keep Local Copy** vs. **Sign out & Clear Device**), dispatching `DND_AUTH_LOGOUT` back to open web app tabs.
- **Visual Customization**:
  - Toggle curated nature scenery backgrounds (`SCENERY`), inspirational focus quotes (`QUOTES`), 24-hour clock format, and Light/Dark theme (`body[data-theme="light"]`).

---

## 2. Three-Layer Focus & Milestone Synchronization

Focus goals and session milestones (`lib/focus/focus-store.ts`) are synchronized across three layers:

```mermaid
flowchart TB
    TabA["Web App Tab A (focus-store.ts)"] <-->|"1. CustomEvents + localStorage"| TabA
    TabA <-->|"2. BroadcastChannel ('dnd_focus_sync') + StorageEvent"| TabB["Web App Tab B"]
    TabA <-->|"3. window.postMessage <-> content.js"| ExtStorage[("chrome.storage.local")]
    ExtStorage <-->|"chrome.storage.onChanged"| NewTab["Extension New Tab (newtab.js)"]
    TabA <-->|"POST / GET /api/sync (__session_milestones__)"| Cloud[("PostgreSQL (UserShortcut)")]
```

### Storage Keys & Events

| Layer | Keys / Channels | Purpose |
| :--- | :--- | :--- |
| **Web App `localStorage`** | `dnd_primary_anchor`, `dnd_primary_anchor_completed`, `dnd_primary_anchor_updated_at`, `dnd_session_milestones`, `dnd_session_milestones_updated_at`, `dnd_session_intent` (legacy fallback) | Local-first persistence with timestamp-based conflict resolution (`updatedAt`). |
| **Cross-Tab Sync** | `BroadcastChannel("dnd_focus_sync")`, `dnd-anchor-updated`, `dnd-milestones-updated`, `dnd-intent-updated` | Instant synchronization across all open Do Not Disturb tabs. |
| **Extension Storage** | `dnd_newtab_focus`, `dnd_session_milestones`, `dnd_session_milestones_updated_at`, `dnd_saved_domains` | Bridged by `extension/content.js` (`DND_SYNC_SETTINGS`, `DND_FOCUS_GOAL_UPDATED`, `DND_MILESTONES_UPDATED`). |
| **PostgreSQL Cloud** | `UserShortcut` (`__primary_anchor__`, `__session_intent__`, `__session_milestones__`) | Persisted via `/api/sync` (`lib/sync/sync-service.ts` & `app/api/sync/route.ts`). |

---

## 3. Offline Mode & Connectivity Resilience

To protect local-first workflows during unstable connections, `components/offline-banner.tsx` monitors connectivity using four complementary signals:

1. **DOM Events**: `window` and `document` `online` / `offline` listeners.
2. **Network Information API**: `navigator.connection` `change` listener (instantaneous in Chromium-based browsers).
3. **Tab Lifecycle**: `focus` and `document.visibilitychange` checks.
4. **Fast Polling**: A `400ms` interval to catch silent OS or DevTools network toggles immediately.

When offline, the banner informs the user that sessions, blocklists, and Flow XP continue saving locally. Upon reconnection, it automatically invokes `syncNow()` to reconcile local state with PostgreSQL.
