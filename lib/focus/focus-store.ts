/**
 * Client-side store for Focus Goal (primary anchor) and Session Milestones.
 * Synchronizes across:
 * 1. Same-tab listeners (custom events + React subscribers)
 * 2. All open web app tabs (localStorage `storage` event + BroadcastChannel)
 * 3. Browser extension New Tab (via content.js window.postMessage bridge)
 */

export interface FocusMilestone {
  id: string;
  text: string;
  completed: boolean;
  createdAt: number;
}

export interface FocusGoalPayload {
  text: string;
  completed: boolean;
  updatedAt: number;
}

export interface MilestonesPayload {
  milestones: FocusMilestone[];
  updatedAt: number;
}

export const ANCHOR_STORAGE_KEY = "dnd_primary_anchor";
export const ANCHOR_COMPLETED_KEY = "dnd_primary_anchor_completed";
export const ANCHOR_UPDATED_AT_KEY = "dnd_primary_anchor_updated_at";
export const INTENT_STORAGE_KEY = "dnd_session_intent";
export const MILESTONES_STORAGE_KEY = "dnd_session_milestones";
export const MILESTONES_UPDATED_AT_KEY = "dnd_session_milestones_updated_at";

export const ANCHOR_UPDATED_EVENT = "dnd-anchor-updated";
export const INTENT_UPDATED_EVENT = "dnd-intent-updated";
export const MILESTONES_UPDATED_EVENT = "dnd-milestones-updated";

const FOCUS_BROADCAST_CHANNEL = "dnd_focus_sync";

function getNumberFromStorage(key: string): number {
  if (typeof window === "undefined") return 0;
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) ? parsed : 0;
  } catch {
    return 0;
  }
}

export function getStoredPrimaryAnchor(): string {
  if (typeof window === "undefined") return "";
  try {
    return localStorage.getItem(ANCHOR_STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

export function getStoredFocusGoalCompleted(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return localStorage.getItem(ANCHOR_COMPLETED_KEY) === "true";
  } catch {
    return false;
  }
}

export function getStoredAnchorUpdatedAt(): number {
  return getNumberFromStorage(ANCHOR_UPDATED_AT_KEY);
}

export function getStoredMilestones(): FocusMilestone[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(MILESTONES_STORAGE_KEY);
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (item): item is FocusMilestone =>
            Boolean(item) &&
            typeof item.id === "string" &&
            typeof item.text === "string"
        ).map((item) => ({
          id: item.id,
          text: item.text,
          completed: Boolean(item.completed),
          createdAt: typeof item.createdAt === "number" ? item.createdAt : Date.now(),
        }));
      }
    }

    // Backward-compatible migration from legacy single dnd_session_intent
    const legacyIntent = (localStorage.getItem(INTENT_STORAGE_KEY) || "").trim();
    if (legacyIntent) {
      const migrated: FocusMilestone[] = [
        {
          id: `ms_${Date.now()}`,
          text: legacyIntent,
          completed: false,
          createdAt: Date.now(),
        },
      ];
      localStorage.setItem(MILESTONES_STORAGE_KEY, JSON.stringify(migrated));
      return migrated;
    }

    return [];
  } catch {
    return [];
  }
}

export function getStoredMilestonesUpdatedAt(): number {
  return getNumberFromStorage(MILESTONES_UPDATED_AT_KEY);
}

function postFocusBroadcast(message: { type: string; payload: unknown }) {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return;
  try {
    const channel = new BroadcastChannel(FOCUS_BROADCAST_CHANNEL);
    channel.postMessage(message);
    channel.close();
  } catch {}
}

export function setStoredPrimaryAnchor(
  text: string,
  options?: { completed?: boolean; updatedAt?: number; fromRemote?: boolean }
): FocusGoalPayload {
  const nextCompleted =
    typeof options?.completed === "boolean"
      ? options.completed
      : text.trim() === ""
      ? false
      : getStoredFocusGoalCompleted();
  const updatedAt = options?.updatedAt ?? Date.now();

  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(ANCHOR_STORAGE_KEY, text);
      localStorage.setItem(ANCHOR_COMPLETED_KEY, String(nextCompleted));
      localStorage.setItem(ANCHOR_UPDATED_AT_KEY, String(updatedAt));
    } catch {}

    window.dispatchEvent(new CustomEvent(ANCHOR_UPDATED_EVENT, { detail: text }));

    if (!options?.fromRemote) {
      postFocusBroadcast({
        type: "FOCUS_GOAL_UPDATED",
        payload: { text, completed: nextCompleted, updatedAt },
      });
    }
  }

  return { text, completed: nextCompleted, updatedAt };
}

export function setStoredFocusGoalCompleted(
  completed: boolean,
  options?: { updatedAt?: number; fromRemote?: boolean }
): FocusGoalPayload {
  const text = getStoredPrimaryAnchor();
  return setStoredPrimaryAnchor(text, {
    completed,
    updatedAt: options?.updatedAt,
    fromRemote: options?.fromRemote,
  });
}

export function saveStoredMilestones(
  milestones: FocusMilestone[],
  options?: { updatedAt?: number; fromRemote?: boolean }
): MilestonesPayload {
  const updatedAt = options?.updatedAt ?? Date.now();
  const firstActive = milestones.find((m) => !m.completed)?.text || milestones[0]?.text || "";

  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(MILESTONES_STORAGE_KEY, JSON.stringify(milestones));
      localStorage.setItem(MILESTONES_UPDATED_AT_KEY, String(updatedAt));
      localStorage.setItem(INTENT_STORAGE_KEY, firstActive);
    } catch {}

    window.dispatchEvent(new CustomEvent(MILESTONES_UPDATED_EVENT, { detail: milestones }));
    window.dispatchEvent(new CustomEvent(INTENT_UPDATED_EVENT, { detail: firstActive }));

    if (!options?.fromRemote) {
      postFocusBroadcast({
        type: "MILESTONES_UPDATED",
        payload: { milestones, updatedAt },
      });
    }
  }

  return { milestones, updatedAt };
}

export function addStoredMilestone(text: string): FocusMilestone[] {
  const trimmed = text.trim();
  if (!trimmed) return getStoredMilestones();
  const current = getStoredMilestones();
  const next: FocusMilestone[] = [
    ...current,
    {
      id: `ms_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      text: trimmed,
      completed: false,
      createdAt: Date.now(),
    },
  ];
  saveStoredMilestones(next);
  return next;
}

export function toggleStoredMilestone(id: string): FocusMilestone[] {
  const current = getStoredMilestones();
  const next = current.map((m) =>
    m.id === id ? { ...m, completed: !m.completed } : m
  );
  saveStoredMilestones(next);
  return next;
}

export function updateStoredMilestoneText(id: string, text: string): FocusMilestone[] {
  const trimmed = text.trim();
  const current = getStoredMilestones();
  const next = trimmed
    ? current.map((m) => (m.id === id ? { ...m, text: trimmed } : m))
    : current.filter((m) => m.id !== id);
  saveStoredMilestones(next);
  return next;
}

export function removeStoredMilestone(id: string): FocusMilestone[] {
  const current = getStoredMilestones();
  const next = current.filter((m) => m.id !== id);
  saveStoredMilestones(next);
  return next;
}

export interface FocusSyncCallbacks {
  onFocusGoalChange?: (goal: FocusGoalPayload) => void;
  onMilestonesChange?: (milestones: FocusMilestone[]) => void;
}

/**
 * Subscribe to Focus Goal & Milestones updates from:
 * - Same-tab custom events
 * - Other web app tabs (`storage` event + `BroadcastChannel`)
 * - Extension New Tab (`window.postMessage` from `content.js`)
 */
export function subscribeToFocusSync(callbacks: FocusSyncCallbacks): () => void {
  if (typeof window === "undefined") return () => {};

  const emitGoal = () => {
    callbacks.onFocusGoalChange?.({
      text: getStoredPrimaryAnchor(),
      completed: getStoredFocusGoalCompleted(),
      updatedAt: getStoredAnchorUpdatedAt(),
    });
  };

  const emitMilestones = () => {
    callbacks.onMilestonesChange?.(getStoredMilestones());
  };

  const handleAnchorEvent = () => emitGoal();
  const handleMilestonesEvent = () => emitMilestones();

  const handleStorage = (e: StorageEvent) => {
    if (
      e.key === ANCHOR_STORAGE_KEY ||
      e.key === ANCHOR_COMPLETED_KEY ||
      e.key === ANCHOR_UPDATED_AT_KEY
    ) {
      emitGoal();
    } else if (
      e.key === MILESTONES_STORAGE_KEY ||
      e.key === MILESTONES_UPDATED_AT_KEY ||
      e.key === INTENT_STORAGE_KEY
    ) {
      emitMilestones();
    }
  };

  let channel: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== "undefined") {
    try {
      channel = new BroadcastChannel(FOCUS_BROADCAST_CHANNEL);
      channel.onmessage = (event) => {
        const msg = event.data;
        if (!msg || typeof msg !== "object") return;
        if (msg.type === "FOCUS_GOAL_UPDATED" && msg.payload) {
          const { text, completed, updatedAt } = msg.payload as FocusGoalPayload;
          const localUpdatedAt = getStoredAnchorUpdatedAt();
          if (!localUpdatedAt || !updatedAt || updatedAt >= localUpdatedAt) {
            setStoredPrimaryAnchor(typeof text === "string" ? text : "", {
              completed: Boolean(completed),
              updatedAt: updatedAt || Date.now(),
              fromRemote: true,
            });
            emitGoal();
          }
        } else if (msg.type === "MILESTONES_UPDATED" && msg.payload) {
          const { milestones, updatedAt } = msg.payload as MilestonesPayload;
          const localUpdatedAt = getStoredMilestonesUpdatedAt();
          if (
            Array.isArray(milestones) &&
            (!localUpdatedAt || !updatedAt || updatedAt >= localUpdatedAt)
          ) {
            saveStoredMilestones(milestones, {
              updatedAt: updatedAt || Date.now(),
              fromRemote: true,
            });
            emitMilestones();
          }
        }
      };
    } catch {}
  }

  const handleWindowMessage = (event: MessageEvent) => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    const data = event.data;
    if (!data || data.source !== "dnd-extension") return;

    if (data.type === "DND_FOCUS_GOAL_UPDATED" && data.focusGoal) {
      const incoming = data.focusGoal as Partial<FocusGoalPayload>;
      const incomingUpdatedAt = typeof incoming.updatedAt === "number" ? incoming.updatedAt : Date.now();
      const localUpdatedAt = getStoredAnchorUpdatedAt();
      if (incomingUpdatedAt >= localUpdatedAt) {
        const nextText = typeof incoming.text === "string" ? incoming.text : "";
        const nextCompleted = Boolean(incoming.completed);
        try {
          localStorage.setItem(ANCHOR_STORAGE_KEY, nextText);
          localStorage.setItem(ANCHOR_COMPLETED_KEY, String(nextCompleted));
          localStorage.setItem(ANCHOR_UPDATED_AT_KEY, String(incomingUpdatedAt));
        } catch {}
        postFocusBroadcast({
          type: "FOCUS_GOAL_UPDATED",
          payload: { text: nextText, completed: nextCompleted, updatedAt: incomingUpdatedAt },
        });
        emitGoal();
      }
    } else if (data.type === "DND_MILESTONES_UPDATED" && Array.isArray(data.milestones)) {
      const incomingUpdatedAt = typeof data.updatedAt === "number" ? data.updatedAt : Date.now();
      const localUpdatedAt = getStoredMilestonesUpdatedAt();
      if (incomingUpdatedAt >= localUpdatedAt) {
        const firstActive =
          data.milestones.find((m: FocusMilestone) => !m.completed)?.text ||
          data.milestones[0]?.text ||
          "";
        try {
          localStorage.setItem(MILESTONES_STORAGE_KEY, JSON.stringify(data.milestones));
          localStorage.setItem(MILESTONES_UPDATED_AT_KEY, String(incomingUpdatedAt));
          localStorage.setItem(INTENT_STORAGE_KEY, firstActive);
        } catch {}
        postFocusBroadcast({
          type: "MILESTONES_UPDATED",
          payload: { milestones: data.milestones, updatedAt: incomingUpdatedAt },
        });
        emitMilestones();
      }
    }
  };

  window.addEventListener(ANCHOR_UPDATED_EVENT, handleAnchorEvent);
  window.addEventListener(MILESTONES_UPDATED_EVENT, handleMilestonesEvent);
  window.addEventListener("storage", handleStorage);
  window.addEventListener("message", handleWindowMessage);

  return () => {
    window.removeEventListener(ANCHOR_UPDATED_EVENT, handleAnchorEvent);
    window.removeEventListener(MILESTONES_UPDATED_EVENT, handleMilestonesEvent);
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener("message", handleWindowMessage);
    if (channel) {
      try {
        channel.close();
      } catch {}
    }
  };
}
