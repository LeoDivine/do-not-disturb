"use client";

import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useMemo,
  useRef,
} from "react";
import { useTheme } from "./theme-context";
import { extensionClient } from "../lib/blocking/extension-client";
import { getStoredBlocklist } from "../lib/blocking/blocklist-store";
import {
  recordCompletedSession,
  toLocalDateString,
  getAdaptiveIntervalRecommendation,
} from "../lib/sessions/session-store";
import {
  getStoredGamification,
  resolveSessionStake,
} from "../lib/gamification/gamification-store";
import { getSoundSynth } from "../lib/sound/sound-synth";
import { playFocusAudio, pauseFocusAudio, stopFocusAudio } from "../lib/sound/audio-coordinator";
import {
  getStoredSettings,
  subscribeToSettings,
  UserSettingsPayload,
  DEFAULT_SETTINGS,
} from "../lib/settings/settings-store";
import {
  HolidayId,
  HOLIDAY_THEMES,
  getNearestHoliday,
  isThemeUnlocked,
} from "../components/gamification/holiday-themes";

export type SessionMode = "focus" | "shortBreak" | "longBreak";
export type VisualMode = "timer" | "garden" | "auto" | HolidayId;
export type { HolidayId };

export interface ModeColorConfig {
  mode: SessionMode;
  name: string;
  badgeLabel: string;
  statusText: string;
  subStatus: string;
  // Color hexes
  primary: string;           // Active accent (light mode)
  primaryDark: string;       // Active accent (dark mode)
  glow: string;              // Glow color (light mode)
  glowDark: string;          // Glow color (dark mode)
  container: string;         // Container bg (light mode)
  containerDark: string;     // Container bg (dark mode)
  border: string;            // Border (light mode)
  borderDark: string;        // Border (dark mode)
  text: string;              // Text accent (light mode)
  textDark: string;          // Text accent (dark mode)
  // Dynamic CSS classes
  badgeClass: string;
  btnPrimaryClass: string;
  ringClass: string;
  borderClass: string;
  dotClass: string;
}

export const MODE_COLORS: Record<SessionMode, ModeColorConfig> = {
  focus: {
    mode: "focus",
    name: "Focus Session",
    badgeLabel: "FOCUS TIME",
    statusText: "",
    subStatus: "Stay in the zone",
    primary: "#0f766e",        // Darker variant of #64ffda for light mode
    primaryDark: "#64ffda",    // Serene Focus electric teal for dark mode
    glow: "#2dd4bf",
    glowDark: "#6bd8cb",
    container: "#ccfbf1",
    containerDark: "#004d40",
    border: "#99f6e4",
    borderDark: "#00bfa5",
    text: "#0f766e",
    textDark: "#80cbc4",
    badgeClass: "bg-teal-500/10 text-[#0f766e] dark:bg-[#004d40] dark:text-[#80cbc4] border-teal-200 dark:border-teal-800/40",
    btnPrimaryClass: "bg-[#0f766e] hover:bg-[#115e59] text-white dark:bg-[#004d40] dark:hover:bg-[#005a4b] dark:text-[#64ffda] border-teal-700/30",
    ringClass: "focus-visible:ring-[#0f766e] dark:focus-visible:ring-[#64ffda]",
    borderClass: "border-teal-700/30 dark:border-teal-500/40",
    dotClass: "bg-[#0f766e] dark:bg-[#64ffda]",
  },
  shortBreak: {
    mode: "shortBreak",
    name: "Short Break",
    badgeLabel: "SHORT BREAK",
    statusText: "Rest & Recharge",
    subStatus: "Free to browse",
    primary: "#0284c7",
    primaryDark: "#38bdf8",
    glow: "#7dd3fc",
    glowDark: "#38bdf8",
    container: "#e0f2fe",
    containerDark: "#0c4a6e",
    border: "#bae6fd",
    borderDark: "#0284c7",
    text: "#0369a1",
    textDark: "#bae6fd",
    badgeClass: "bg-sky-500/10 text-sky-600 dark:bg-[#0c4a6e] dark:text-[#7dd3fc] border-sky-200 dark:border-sky-800/40",
    btnPrimaryClass: "bg-[#0284c7] hover:bg-[#0369a1] text-white dark:bg-[#0c4a6e] dark:hover:bg-[#075985] dark:text-[#38bdf8] border-sky-600/30",
    ringClass: "focus-visible:ring-[#0284c7] dark:focus-visible:ring-[#38bdf8]",
    borderClass: "border-sky-500/30 dark:border-sky-500/40",
    dotClass: "bg-[#0284c7] dark:bg-[#38bdf8]",
  },
  longBreak: {
    mode: "longBreak",
    name: "Long Break",
    badgeLabel: "LONG BREAK",
    statusText: "Time to Recharge",
    subStatus: "Free to browse",
    primary: "#ea580c",
    primaryDark: "#fb923c",
    glow: "#fed7aa",
    glowDark: "#ffb59a",
    container: "#ffedd5",
    containerDark: "#7c2d12",
    border: "#fed7aa",
    borderDark: "#ea580c",
    text: "#c2410c",
    textDark: "#ffedd5",
    badgeClass: "bg-orange-500/10 text-orange-600 dark:bg-[#7c2d12] dark:text-[#ffedd5] border-orange-200 dark:border-orange-800/40",
    btnPrimaryClass: "bg-[#ea580c] hover:bg-[#c2410c] text-white dark:bg-[#7c2d12] dark:hover:bg-[#9a3412] dark:text-[#fb923c] border-orange-600/30",
    ringClass: "focus-visible:ring-[#ea580c] dark:focus-visible:ring-[#fb923c]",
    borderClass: "border-orange-500/30 dark:border-orange-500/40",
    dotClass: "bg-[#ea580c] dark:bg-[#fb923c]",
  },
};

export const getModeDurations = (s?: UserSettingsPayload): Record<SessionMode, number> => {
  const settings = s || DEFAULT_SETTINGS;
  const baseFocus = settings.deepFocusMinutes || 25;
  const baseShort = settings.shortBreakMinutes || 5;
  const baseLong = settings.longBreakMinutes || 15;

  if (settings.adaptiveIntervals && typeof window !== "undefined") {
    const rec = getAdaptiveIntervalRecommendation(baseFocus, baseShort, baseLong);
    return {
      focus: rec.focusMinutes * 60,
      shortBreak: rec.shortBreakMinutes * 60,
      longBreak: rec.longBreakMinutes * 60,
    };
  }

  return {
    focus: baseFocus * 60,
    shortBreak: baseShort * 60,
    longBreak: baseLong * 60,
  };
};

export const MODE_DEFAULT_DURATIONS: Record<SessionMode, number> = getModeDurations(DEFAULT_SETTINGS);

interface TimerContextType {
  mode: SessionMode;
  setMode: (mode: SessionMode) => void;
  visualMode: VisualMode;
  resolvedVisualMode: "timer" | "garden" | HolidayId;
  setVisualMode: (mode: VisualMode | ((prev: VisualMode) => VisualMode)) => void;
  toggleVisualMode: () => void;
  secondsLeft: number;
  totalSeconds: number;
  isRunning: boolean;
  cycle: number;
  totalCycles: number;
  resetCycle: () => void;
  startTimer: () => void;
  pauseTimer: () => void;
  toggleTimer: () => void;
  resetTimer: () => void;
  skipTimer: () => void;
  formatTime: (secs?: number) => string;
  toggleMiniWindow: () => void;
  isMiniWindowActive: boolean;
  setIsMiniWindowActive: (active: boolean) => void;
  registerMiniWindow: (toggleFn: () => void) => void;
  activeColor: string; // Resolves according to light/dark
  activeGlow: string;
  activeContainer: string;
  activeBorder: string;
  activeText: string;
  colors: ModeColorConfig;
  allModeColors: Record<SessionMode, ModeColorConfig>;
  settings: UserSettingsPayload;
  durations: Record<SessionMode, number>;
  isSettingsLocked: boolean;
}

const TimerContext = createContext<TimerContextType | null>(null);

const TIMER_STORAGE_KEY = "dnd-active-timer-state";

interface PersistedTimerState {
  mode: SessionMode;
  secondsLeft: number;
  totalSeconds: number;
  isRunning: boolean;
  endsAt: number | null;
  cycle: number;
  sessionId: string | null;
  updatedAt?: number;
  cycleDate?: string;
}

function getInitialTimerState(): PersistedTimerState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(TIMER_STORAGE_KEY);
    if (raw) {
      return JSON.parse(raw);
    }
  } catch {}
  return null;
}

export function TimerProvider({ children }: { children: React.ReactNode }) {
  const { isDark } = useTheme();

  // Settings state and ref
  const [settings, setSettings] = useState<UserSettingsPayload>(DEFAULT_SETTINGS);
  const settingsRef = useRef<UserSettingsPayload>(settings);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const durations = useMemo(() => getModeDurations(settings), [settings]);
  const durationsRef = useRef(durations);
  useEffect(() => {
    durationsRef.current = durations;
  }, [durations]);

  const totalCycles = settings.longBreakCadence || 4;
  const totalCyclesRef = useRef(totalCycles);
  useEffect(() => {
    totalCyclesRef.current = totalCycles;
  }, [totalCycles]);

  const defaultDuration = DEFAULT_SETTINGS.deepFocusMinutes * 60;

  const [mode, setModeState] = useState<SessionMode>("focus");
  const modeRef = useRef<SessionMode>(mode);
  useEffect(() => {
    modeRef.current = mode;
    if (typeof window !== "undefined") {
      try {
        getSoundSynth().setFocusStateProfile(mode);
      } catch {}
    }
  }, [mode]);

  // Visualizer display mode: Circular Arc, Blooming Zen Garden, or Seasonal Holiday Themes
  const isValidVisualMode = useCallback((val: string | null): val is VisualMode => {
    return val === "timer" || val === "garden" || val === "auto" || (Boolean(val) && val! in HOLIDAY_THEMES);
  }, []);

  const [visualMode, setVisualModeState] = useState<VisualMode>("timer");

  const resolvedVisualMode = useMemo<"timer" | "garden" | HolidayId>(() => {
    const rawMode = visualMode === "auto" ? getNearestHoliday().id : visualMode;
    // Check if the theme is unlocked for the user's current level
    if (typeof window !== "undefined") {
      const userLevel = getStoredGamification().level;
      if (!isThemeUnlocked(rawMode, userLevel)) {
        return "timer";
      }
    }
    return rawMode;
  }, [visualMode]);

  const setVisualMode = useCallback((val: VisualMode | ((prev: VisualMode) => VisualMode)) => {
    setVisualModeState((prev) => {
      const next = typeof val === "function" ? val(prev) : val;
      if (typeof window !== "undefined") {
        try {
          localStorage.setItem("dnd_visual_mode", next);
          window.dispatchEvent(new CustomEvent("dnd-visual-mode-updated", { detail: next }));
        } catch {}
      }
      return next;
    });
  }, []);

  const toggleVisualMode = useCallback(() => {
    setVisualMode((prev) => {
      if (prev === "timer") return "garden";
      if (prev === "garden") return "auto";
      return "timer";
    });
  }, [setVisualMode]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("dnd_visual_mode");
      if (isValidVisualMode(saved)) {
        setVisualModeState(saved);
      }
    }
    const handleStorage = (e: StorageEvent) => {
      if (e.key === "dnd_visual_mode" && isValidVisualMode(e.newValue)) {
        setVisualModeState(e.newValue);
      }
    };
    const handleCustom = (e: Event) => {
      const ce = e as CustomEvent;
      if (isValidVisualMode(ce.detail)) {
        setVisualModeState(ce.detail);
      }
    };
    window.addEventListener("storage", handleStorage);
    window.addEventListener("dnd-visual-mode-updated", handleCustom);
    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener("dnd-visual-mode-updated", handleCustom);
    };
  }, [isValidVisualMode]);

  const [secondsLeft, setSecondsLeft] = useState<number>(defaultDuration);
  const secondsLeftRef = useRef<number>(secondsLeft);
  useEffect(() => {
    secondsLeftRef.current = secondsLeft;
  }, [secondsLeft]);

  const [totalSeconds, setTotalSeconds] = useState<number>(defaultDuration);
  const totalSecondsRef = useRef<number>(totalSeconds);
  useEffect(() => {
    totalSecondsRef.current = totalSeconds;
  }, [totalSeconds]);

  const [isRunning, setIsRunning] = useState<boolean>(false);
  const isRunningRef = useRef<boolean>(isRunning);
  useEffect(() => {
    isRunningRef.current = isRunning;
  }, [isRunning]);

  const [cycle, setCycle] = useState<number>(1);
  const cycleRef = useRef<number>(cycle);
  useEffect(() => {
    cycleRef.current = cycle;
  }, [cycle]);
  const cycleDateRef = useRef<string>("");
  useEffect(() => {
    if (!cycleDateRef.current) {
      cycleDateRef.current = toLocalDateString(new Date());
    }
  }, []);

  const endsAtRef = useRef<number | null>(null);
  const sessionIdRef = useRef<string | null>(null);

  // Sync mode to document element data attribute
  const applyModeAttribute = (m: SessionMode) => {
    if (typeof document !== "undefined") {
      document.documentElement.setAttribute("data-mode", m);
    }
  };

  useEffect(() => {
    applyModeAttribute(mode);
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem("dnd-session-mode", mode);
      } catch {}
    }
  }, [mode]);

  // Helper to persist state and broadcast to all open tabs
  const persistAndBroadcast = useCallback((newState: PersistedTimerState) => {
    if (typeof window === "undefined") return;
    try {
      const todayStr = toLocalDateString(new Date());
      const stateWithDate: PersistedTimerState = {
        cycleDate: newState.cycleDate || cycleDateRef.current || todayStr,
        ...newState,
        updatedAt: Date.now(),
      };
      localStorage.setItem(TIMER_STORAGE_KEY, JSON.stringify(stateWithDate));
      localStorage.setItem("dnd-session-mode", newState.mode);

      if (typeof BroadcastChannel !== "undefined") {
        const bc = new BroadcastChannel("dnd-timer-channel");
        bc.postMessage({ type: "TIMER_SYNC", state: stateWithDate });
        bc.close();
      }
    } catch {}
  }, []);

  // Helper to report live timer status to server for Superadmin real-time telemetry (privacy-first)
  const reportServerTimerStatus = useCallback(
    (
      action: "start" | "pause" | "heartbeat" | "stop",
      running: boolean,
      currentMode: SessionMode,
      endsAt: number | null,
      remaining: number,
      planned?: number
    ) => {
      if (typeof window === "undefined") return;
      if (window.location.pathname.startsWith("/blocked")) return;

      const totalDuration =
        planned || (durationsRef.current ? durationsRef.current[currentMode] : 25 * 60);
      const anchor = localStorage.getItem("dnd_primary_anchor") || "";
      const intent = localStorage.getItem("dnd_session_intent") || "";
      const hasAnchor = Boolean(anchor.trim() || intent.trim());
      const currentCycle = cycleRef.current || 1;
      const currentTotalCycles = totalCyclesRef.current || 4;

      // Guests get a server-signed, tab-scoped token for the anonymous
      // live-timer count. Kept in sessionStorage only, so it is discarded when
      // the tab closes and can't link a guest's visits together.
      let guestToken = "";
      try {
        localStorage.removeItem("dnd_ephemeral_pulse_id"); // left by older versions
        sessionStorage.removeItem("dnd_ephemeral_pulse_id");
        guestToken = sessionStorage.getItem("dnd_live_guest_token") || "";
      } catch {}

      fetch("/api/timer/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          mode: currentMode,
          isRunning: running,
          plannedSeconds: totalDuration,
          remainingSeconds: remaining,
          endsAt,
          cycle: currentCycle,
          totalCycles: currentTotalCycles,
          hasAnchor,
          guestToken: guestToken || undefined,
        }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data && typeof data.guestToken === "string") {
            try {
              sessionStorage.setItem("dnd_live_guest_token", data.guestToken);
            } catch {}
          }
        })
        .catch(() => {});
    },
    []
  );

  // Helper to safely sync with browser extension
  const dispatchExtensionSync = useCallback(
    (running: boolean, currentMode: SessionMode, endsAt: number | null, remaining: number) => {
      if (typeof window === "undefined") return;
      // The /blocked deflection page must NEVER dispatch automatic extension syncs
      if (window.location.pathname.startsWith("/blocked")) {
        return;
      }

      if (!sessionIdRef.current) {
        sessionIdRef.current = `sess_${Date.now()}`;
      }

      const endpoints = getStoredBlocklist();
      const activeDomains = endpoints
        .filter((e) => e.active)
        .map((e) => ({
          id: e.id,
          hostname: e.domain,
          includeSubdomains: Boolean(e.subdomainNote),
          category: e.category,
          enabled: e.active,
        }));

      const redirectUrl = `${window.location.origin}/blocked`;
      const isStrict = settingsRef.current.strictBlocking === "STRICT";
      const anchor = typeof window !== "undefined" ? localStorage.getItem("dnd_primary_anchor") || "" : "";
      const intent = typeof window !== "undefined" ? localStorage.getItem("dnd_session_intent") || "" : "";
      const totalDuration = durationsRef.current ? durationsRef.current[currentMode] : 25 * 60;
      const currentCycle = cycleRef.current || 1;
      const currentTotalCycles = totalCyclesRef.current || 4;

      // Focus mode blocking behavior:
      // When running -> block active domains
      // When paused -> if STRICT, continue blocking active domains; if SUSPEND, remove blocking
      const shouldBlock = currentMode === "focus" && (running || isStrict);

      if (shouldBlock) {
        extensionClient.syncSession(
          {
            id: sessionIdRef.current,
            status: running ? "running" : "paused",
            mode: "focus",
            secondsRemaining: remaining,
            endsAt,
            totalDuration,
            cycle: currentCycle,
            totalCycles: currentTotalCycles,
            anchor,
            intent,
          },
          activeDomains,
          redirectUrl,
          true
        );
      } else {
        extensionClient.syncSession(
          {
            id: sessionIdRef.current,
            status: running ? "running" : "paused",
            mode: currentMode,
            secondsRemaining: remaining,
            endsAt,
            totalDuration,
            cycle: currentCycle,
            totalCycles: currentTotalCycles,
            anchor,
            intent,
          },
          [],
          redirectUrl,
          true
        );
      }
    },
    []
  );

  // Helper to verify if the active cycle belongs to an earlier calendar day and reset if needed
  const checkDailyCycleReset = useCallback(() => {
    const todayStr = toLocalDateString(new Date());
    if (cycleDateRef.current && cycleDateRef.current !== todayStr) {
      cycleDateRef.current = todayStr;
      setCycle(1);
      cycleRef.current = 1;

      persistAndBroadcast({
        mode: modeRef.current,
        secondsLeft: secondsLeftRef.current,
        totalSeconds: totalSecondsRef.current,
        isRunning: isRunningRef.current,
        endsAt: endsAtRef.current,
        cycle: 1,
        cycleDate: todayStr,
        sessionId: sessionIdRef.current,
      });

      dispatchExtensionSync(
        isRunningRef.current,
        modeRef.current,
        endsAtRef.current,
        secondsLeftRef.current
      );
      return true;
    }
    if (!cycleDateRef.current) {
      cycleDateRef.current = todayStr;
    }
    return false;
  }, [persistAndBroadcast, dispatchExtensionSync]);

  const resetCycle = useCallback(() => {
    const todayStr = toLocalDateString(new Date());
    cycleDateRef.current = todayStr;
    setCycle(1);
    cycleRef.current = 1;

    persistAndBroadcast({
      mode: modeRef.current,
      secondsLeft: secondsLeftRef.current,
      totalSeconds: totalSecondsRef.current,
      isRunning: isRunningRef.current,
      endsAt: endsAtRef.current,
      cycle: 1,
      cycleDate: todayStr,
      sessionId: sessionIdRef.current,
    });

    dispatchExtensionSync(
      isRunningRef.current,
      modeRef.current,
      endsAtRef.current,
      secondsLeftRef.current
    );
  }, [persistAndBroadcast, dispatchExtensionSync]);

  // Daily cycle reset monitor: checks date rollover periodically, on tab visibility change, and on window focus
  useEffect(() => {
    const handleCheck = () => {
      checkDailyCycleReset();
    };

    // Periodic check every 5 seconds
    const interval = setInterval(handleCheck, 5000);

    // Immediate check on visibility change or window focus
    const onVisibilityChange = () => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        handleCheck();
      }
    };

    window.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("focus", handleCheck);

    return () => {
      clearInterval(interval);
      window.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("focus", handleCheck);
    };
  }, [checkDailyCycleReset]);

  // Cross-platform & cross-tab settings subscription
  useEffect(() => {
    const unsubscribe = subscribeToSettings((newSettings) => {
      setSettings(newSettings);
      const newDurations = getModeDurations(newSettings);

      // If timer is completely idle at full duration, immediately update duration to reflect the new setting
      if (!isRunningRef.current && secondsLeftRef.current >= totalSecondsRef.current) {
        const curMode = modeRef.current;
        const newDur = newDurations[curMode];
        setTotalSeconds(newDur);
        setSecondsLeft(newDur);

        persistAndBroadcast({
          mode: curMode,
          secondsLeft: newDur,
          totalSeconds: newDur,
          isRunning: false,
          endsAt: null,
          cycle: cycleRef.current,
          sessionId: sessionIdRef.current,
        });
      }

      // If in focus mode and paused, strictBlocking setting may have been toggled
      if (modeRef.current === "focus" && !isRunningRef.current) {
        dispatchExtensionSync(false, "focus", null, secondsLeftRef.current);
      }
    });

    return unsubscribe;
  }, [persistAndBroadcast, dispatchExtensionSync]);

  // Initialize from storage & listen for cross-tab updates
  useEffect(() => {
    if (typeof window === "undefined") return;

    // Load initial settings from storage on mount
    const storedSettings = getStoredSettings();
    setSettings(storedSettings);
    const initialDurations = getModeDurations(storedSettings);

    const applyState = (saved: PersistedTimerState) => {
      const now = Date.now();
      const currentDurations = durationsRef.current || initialDurations;
      const targetMode = saved.mode || "focus";
      const fallbackDuration = currentDurations[targetMode] || 25 * 60;
      const todayStr = toLocalDateString(new Date());

      // Check if saved state cycle is from a previous calendar day
      const isPreviousDay = saved.cycleDate
        ? saved.cycleDate !== todayStr
        : saved.updatedAt
        ? toLocalDateString(new Date(saved.updatedAt)) !== todayStr
        : false;

      // Always reset to cycle 1 on a new day
      const effectiveCycle = isPreviousDay ? 1 : (saved.cycle || 1);
      cycleDateRef.current = todayStr;

      if (saved.isRunning && saved.endsAt && saved.endsAt > now) {
        const remaining = Math.max(0, Math.ceil((saved.endsAt - now) / 1000));
        const planned = saved.totalSeconds || fallbackDuration;
        setModeState(targetMode);
        setTotalSeconds(planned);
        setSecondsLeft(remaining);
        setIsRunning(true);
        endsAtRef.current = saved.endsAt;
        sessionIdRef.current = saved.sessionId || `sess_${now}`;
        setCycle(effectiveCycle);
        cycleRef.current = effectiveCycle;
        applyModeAttribute(targetMode);
        reportServerTimerStatus("heartbeat", true, targetMode, saved.endsAt, remaining, planned);
      } else if (saved.isRunning && saved.endsAt && saved.endsAt <= now) {
        // Session ended while the tab was hidden, suspended, or closed: record it so it's not lost!
        if (targetMode === "focus") {
          try {
            const record = recordCompletedSession({
              mode: "focus",
              plannedSeconds: saved.totalSeconds || fallbackDuration,
              actualSeconds: saved.totalSeconds || fallbackDuration,
              goal: typeof window !== "undefined" ? localStorage.getItem("dnd_primary_anchor") || undefined : undefined,
              intent: typeof window !== "undefined" ? localStorage.getItem("dnd_session_intent") || undefined : undefined,
              cycle: saved.cycle || 1,
              totalCycles: totalCyclesRef.current || 4,
            });
            // The session finished at full length, so its stake is won
            resolveSessionStake(true, record);
          } catch (e) {
            console.error("Failed to record background completed session", e);
          }
        }

        // Advance to next mode
        const nextMode: SessionMode = targetMode === "focus" ? "shortBreak" : "focus";
        const nextDuration = currentDurations[nextMode] || 5 * 60;

        let nextCycle = 1;
        if (!isPreviousDay) {
          const maxCadence = totalCyclesRef.current || 4;
          const candidate = targetMode === "focus" ? (saved.cycle || 1) + 1 : (saved.cycle || 1);
          nextCycle = candidate > maxCadence ? 1 : candidate;
        }

        setModeState(nextMode);
        setTotalSeconds(nextDuration);
        setSecondsLeft(nextDuration);
        setIsRunning(false);
        endsAtRef.current = null;
        sessionIdRef.current = null;
        setCycle(nextCycle);
        cycleRef.current = nextCycle;
        applyModeAttribute(nextMode);

        const newState: PersistedTimerState = {
          mode: nextMode,
          secondsLeft: nextDuration,
          totalSeconds: nextDuration,
          isRunning: false,
          endsAt: null,
          cycle: nextCycle,
          cycleDate: todayStr,
          sessionId: null,
        };
        persistAndBroadcast(newState);
        dispatchExtensionSync(false, nextMode, null, nextDuration);
        reportServerTimerStatus("stop", false, nextMode, null, nextDuration, nextDuration);
      } else {
        const planned = saved.totalSeconds || fallbackDuration;
        const remaining = saved.secondsLeft ?? fallbackDuration;
        setModeState(targetMode);
        setTotalSeconds(planned);
        setSecondsLeft(remaining);
        setIsRunning(false);
        endsAtRef.current = null;
        sessionIdRef.current = saved.sessionId;
        setCycle(effectiveCycle);
        cycleRef.current = effectiveCycle;
        applyModeAttribute(targetMode);

        if (remaining < planned && remaining > 0) {
          reportServerTimerStatus("pause", false, targetMode, null, remaining, planned);
        }

        if (isPreviousDay) {
          persistAndBroadcast({
            mode: targetMode,
            secondsLeft: saved.secondsLeft ?? fallbackDuration,
            totalSeconds: saved.totalSeconds || fallbackDuration,
            isRunning: false,
            endsAt: null,
            cycle: 1,
            cycleDate: todayStr,
            sessionId: saved.sessionId,
          });
        }
      }
    };

    try {
      const raw = localStorage.getItem(TIMER_STORAGE_KEY);
      if (raw) {
        applyState(JSON.parse(raw));
      } else {
        const focusDuration = initialDurations.focus;
        setSecondsLeft(focusDuration);
        setTotalSeconds(focusDuration);
        setCycle(1);
        cycleRef.current = 1;
        cycleDateRef.current = toLocalDateString(new Date());
        applyModeAttribute("focus");
      }
    } catch {
      applyModeAttribute("focus");
    }

    // Cross-tab broadcast listener
    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      bc = new BroadcastChannel("dnd-timer-channel");
      bc.onmessage = (ev) => {
        if (ev.data?.type === "TIMER_SYNC" && ev.data.state) {
          applyState(ev.data.state);
        }
      };
    }

    const onStorage = (e: StorageEvent) => {
      if (e.key === TIMER_STORAGE_KEY && e.newValue) {
        try {
          applyState(JSON.parse(e.newValue));
        } catch {}
      }
    };

    window.addEventListener("storage", onStorage);
    return () => {
      bc?.close();
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const setMode = useCallback(
    (newMode: SessionMode) => {
      checkDailyCycleReset();
      setModeState(newMode);
      setIsRunning(false);
      try {
        stopFocusAudio();
      } catch {}
      endsAtRef.current = null;
      const duration = durationsRef.current[newMode];
      setTotalSeconds(duration);
      setSecondsLeft(duration);
      applyModeAttribute(newMode);

      const currentCycle = cycleRef.current;
      const todayStr = toLocalDateString(new Date());
      const newState: PersistedTimerState = {
        mode: newMode,
        secondsLeft: duration,
        totalSeconds: duration,
        isRunning: false,
        endsAt: null,
        cycle: currentCycle,
        cycleDate: todayStr,
        sessionId: sessionIdRef.current,
      };
      persistAndBroadcast(newState);
      dispatchExtensionSync(false, newMode, null, duration);
      reportServerTimerStatus("stop", false, newMode, null, duration, duration);
    },
    [checkDailyCycleReset, persistAndBroadcast, dispatchExtensionSync, reportServerTimerStatus]
  );

  // Accurate countdown timer loop with timestamp reconciliation & automation support
  useEffect(() => {
    if (!isRunning) {
      return;
    }

    const interval = setInterval(() => {
      if (!endsAtRef.current) return;
      const remainingMs = Math.max(0, endsAtRef.current - Date.now());
      const remainingSecs = Math.ceil(remainingMs / 1000);

      if (remainingSecs <= 0) {
        // Clear immediately to prevent concurrent interval re-triggers
        endsAtRef.current = null;

        // Check if date changed during session
        const todayStr = toLocalDateString(new Date());
        let isNewDay = false;
        if (cycleDateRef.current && cycleDateRef.current !== todayStr) {
          cycleDateRef.current = todayStr;
          isNewDay = true;
        }

        // Save real session history record for completed focus sprints
        if (mode === "focus") {
          try {
            const record = recordCompletedSession({
              mode: "focus",
              plannedSeconds: totalSeconds,
              actualSeconds: totalSeconds,
              goal: typeof window !== "undefined" ? localStorage.getItem("dnd_primary_anchor") || undefined : undefined,
              intent: typeof window !== "undefined" ? localStorage.getItem("dnd_session_intent") || undefined : undefined,
              cycle: cycleRef.current,
              totalCycles: totalCyclesRef.current,
            });
            resolveSessionStake(true, record);
          } catch (e) {
            console.error("Failed to record completed session", e);
          }
        }

        // Play completion chime if enabled in user settings
        if (typeof window !== "undefined" && settingsRef.current.completionChime) {
          try {
            getSoundSynth().playChime(settingsRef.current.bgAmbienceVolume);
          } catch (e) {
            console.warn("Could not play completion chime", e);
          }
        }

        // Determine next mode and whether to auto-start
        let nextMode: SessionMode;
        let nextCycle = isNewDay ? 1 : cycleRef.current;
        let shouldAutoStart = false;

        if (mode === "focus") {
          if (isNewDay) {
            nextMode = "shortBreak";
            nextCycle = 1;
          } else if (cycleRef.current >= totalCyclesRef.current) {
            nextMode = "longBreak";
            nextCycle = 1;
          } else {
            nextMode = "shortBreak";
            nextCycle = cycleRef.current + 1;
          }
          shouldAutoStart = Boolean(settingsRef.current.autoStartBreaks);
        } else {
          nextMode = "focus";
          if (isNewDay) {
            nextCycle = 1;
          }
          shouldAutoStart = Boolean(settingsRef.current.autoStartFocus);
        }

        const nextDuration = durationsRef.current[nextMode];
        setCycle(nextCycle);
        cycleRef.current = nextCycle;
        setModeState(nextMode);
        applyModeAttribute(nextMode);
        setTotalSeconds(nextDuration);

        if (shouldAutoStart) {
          const newEndsAt = Date.now() + nextDuration * 1000;
          const newSessionId = `sess_${Date.now()}`;
          endsAtRef.current = newEndsAt;
          sessionIdRef.current = newSessionId;
          setSecondsLeft(nextDuration);
          setIsRunning(true);

          if (nextMode === "focus") {
            try {
              playFocusAudio();
            } catch {}
          } else {
            try {
              pauseFocusAudio({ isBreakTransition: true });
            } catch {}
          }

          const newState: PersistedTimerState = {
            mode: nextMode,
            secondsLeft: nextDuration,
            totalSeconds: nextDuration,
            isRunning: true,
            endsAt: newEndsAt,
            cycle: nextCycle,
            cycleDate: todayStr,
            sessionId: newSessionId,
          };
          persistAndBroadcast(newState);
          dispatchExtensionSync(true, nextMode, newEndsAt, nextDuration);
          reportServerTimerStatus("start", true, nextMode, newEndsAt, nextDuration, nextDuration);
        } else {
          try {
            pauseFocusAudio({ isBreakTransition: mode === "focus" });
          } catch {}
          endsAtRef.current = null;
          sessionIdRef.current = null;
          setIsRunning(false);
          setSecondsLeft(nextDuration);

          const newState: PersistedTimerState = {
            mode: nextMode,
            secondsLeft: nextDuration,
            totalSeconds: nextDuration,
            isRunning: false,
            endsAt: null,
            cycle: nextCycle,
            cycleDate: todayStr,
            sessionId: null,
          };
          persistAndBroadcast(newState);
          if (typeof window !== "undefined") {
            extensionClient.stopSession();
          }
          dispatchExtensionSync(false, nextMode, null, nextDuration);
          reportServerTimerStatus("stop", false, nextMode, null, nextDuration, nextDuration);
        }
      } else {
        setSecondsLeft(remainingSecs);
      }
    }, 500);

    return () => clearInterval(interval);
  }, [isRunning, mode, totalSeconds, persistAndBroadcast, dispatchExtensionSync, reportServerTimerStatus]);

  // Immediate + periodic 15s server heartbeat while timer is running or paused mid-session
  const isPausedMidSession = !isRunning && secondsLeft < totalSeconds && secondsLeft > 0;
  useEffect(() => {
    if (!isRunning && !isPausedMidSession) return;

    const sendHeartbeat = () => {
      const curRemaining =
        isRunningRef.current && endsAtRef.current
          ? Math.max(0, Math.ceil((endsAtRef.current - Date.now()) / 1000))
          : secondsLeftRef.current;

      reportServerTimerStatus(
        "heartbeat",
        isRunningRef.current,
        modeRef.current,
        endsAtRef.current,
        curRemaining,
        totalSecondsRef.current
      );
    };

    // Report immediately when effect activates (e.g. page load, tab sync, or hot reload)
    sendHeartbeat();

    const hb = setInterval(sendHeartbeat, 15000);
    return () => clearInterval(hb);
  }, [isRunning, isPausedMidSession, mode, totalSeconds, reportServerTimerStatus]);

  const startTimer = useCallback(() => {
    checkDailyCycleReset();
    const currentCycle = cycleRef.current;
    const newEndsAt = Date.now() + secondsLeftRef.current * 1000;
    if (!sessionIdRef.current) {
      sessionIdRef.current = `sess_${Date.now()}`;
    }
    endsAtRef.current = newEndsAt;
    setIsRunning(true);

    if (mode === "focus") {
      try {
        playFocusAudio();
      } catch {}
    }

    const newState: PersistedTimerState = {
      mode,
      secondsLeft: secondsLeftRef.current,
      totalSeconds,
      isRunning: true,
      endsAt: newEndsAt,
      cycle: currentCycle,
      sessionId: sessionIdRef.current,
    };
    persistAndBroadcast(newState);
    dispatchExtensionSync(true, mode, newEndsAt, secondsLeftRef.current);
    reportServerTimerStatus("start", true, mode, newEndsAt, secondsLeftRef.current, totalSeconds);
  }, [mode, totalSeconds, checkDailyCycleReset, persistAndBroadcast, dispatchExtensionSync, reportServerTimerStatus]);

  const pauseTimer = useCallback(() => {
    checkDailyCycleReset();
    const currentCycle = cycleRef.current;
    let remainingSecs = secondsLeftRef.current;
    if (endsAtRef.current) {
      const remainingMs = Math.max(0, endsAtRef.current - Date.now());
      remainingSecs = Math.ceil(remainingMs / 1000);
      setSecondsLeft(remainingSecs);
      endsAtRef.current = null;
    }
    setIsRunning(false);

    // Pausing the timer automatically pauses all playing audio
    try {
      pauseFocusAudio();
    } catch {}

    const newState: PersistedTimerState = {
      mode,
      secondsLeft: remainingSecs,
      totalSeconds,
      isRunning: false,
      endsAt: null,
      cycle: currentCycle,
      sessionId: sessionIdRef.current,
    };
    persistAndBroadcast(newState);
    dispatchExtensionSync(false, mode, null, remainingSecs);
    reportServerTimerStatus("pause", false, mode, null, remainingSecs, totalSeconds);
  }, [mode, totalSeconds, checkDailyCycleReset, persistAndBroadcast, dispatchExtensionSync, reportServerTimerStatus]);

  const toggleTimer = useCallback(() => {
    if (isRunning) {
      pauseTimer();
    } else {
      startTimer();
    }
  }, [isRunning, pauseTimer, startTimer]);

  const resetTimer = useCallback(() => {
    checkDailyCycleReset();
    const currentCycle = cycleRef.current;
    const elapsed = totalSeconds - secondsLeftRef.current;
    if (mode === "focus" && elapsed >= 60 && (isRunning || sessionIdRef.current)) {
      try {
        const record = recordCompletedSession({
          mode: "focus",
          plannedSeconds: totalSeconds,
          actualSeconds: elapsed,
          endedEarly: true,
          goal: typeof window !== "undefined" ? localStorage.getItem("dnd_primary_anchor") || undefined : undefined,
          intent: typeof window !== "undefined" ? localStorage.getItem("dnd_session_intent") || undefined : undefined,
          cycle: currentCycle,
          totalCycles: totalCyclesRef.current,
        });
        resolveSessionStake(false, record);
      } catch {}
    }

    setIsRunning(false);
    try {
      stopFocusAudio();
    } catch {}
    endsAtRef.current = null;
    sessionIdRef.current = null;
    const duration = durationsRef.current[mode];
    setSecondsLeft(duration);
    setTotalSeconds(duration);

    persistAndBroadcast({
      mode,
      secondsLeft: duration,
      totalSeconds: duration,
      isRunning: false,
      endsAt: null,
      cycle: currentCycle,
      sessionId: null,
    });

    if (typeof window !== "undefined") {
      extensionClient.stopSession();
      dispatchExtensionSync(false, mode, null, duration);
      reportServerTimerStatus("stop", false, mode, null, duration, duration);
    }
  }, [mode, totalSeconds, isRunning, checkDailyCycleReset, persistAndBroadcast, dispatchExtensionSync, reportServerTimerStatus]);

  const skipTimer = useCallback(() => {
    checkDailyCycleReset();
    const currentCycle = cycleRef.current;
    const elapsed = totalSeconds - secondsLeftRef.current;
    if (mode === "focus" && elapsed >= 60 && (isRunning || sessionIdRef.current)) {
      try {
        const record = recordCompletedSession({
          mode: "focus",
          plannedSeconds: totalSeconds,
          actualSeconds: elapsed,
          endedEarly: true,
          goal: typeof window !== "undefined" ? localStorage.getItem("dnd_primary_anchor") || undefined : undefined,
          intent: typeof window !== "undefined" ? localStorage.getItem("dnd_session_intent") || undefined : undefined,
          cycle: currentCycle,
          totalCycles: totalCyclesRef.current,
        });
        resolveSessionStake(false, record);
      } catch {}
    }

    setIsRunning(false);
    try {
      stopFocusAudio();
    } catch {}
    endsAtRef.current = null;
    sessionIdRef.current = null;

    const nextMode: SessionMode = mode === "focus" ? "shortBreak" : "focus";
    const nextDuration = durationsRef.current[nextMode];

    persistAndBroadcast({
      mode: nextMode,
      secondsLeft: nextDuration,
      totalSeconds: nextDuration,
      isRunning: false,
      endsAt: null,
      cycle: currentCycle,
      sessionId: null,
    });

    if (typeof window !== "undefined") {
      extensionClient.stopSession();
      dispatchExtensionSync(false, nextMode, null, nextDuration);
      reportServerTimerStatus("stop", false, nextMode, null, nextDuration, nextDuration);
    }

    setMode(nextMode);
    setSecondsLeft(nextDuration);
    setTotalSeconds(nextDuration);
  }, [mode, totalSeconds, isRunning, checkDailyCycleReset, setMode, persistAndBroadcast, dispatchExtensionSync, reportServerTimerStatus]);

  const formatTime = useCallback((secs: number = secondsLeft) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  }, [secondsLeft]);

  // Mini Window / Browser PiP handlers
  const [isMiniWindowActive, setIsMiniWindowActive] = useState<boolean>(false);
  const miniWindowToggleRef = useRef<(() => void) | null>(null);

  const registerMiniWindow = useCallback((toggleFn: () => void) => {
    miniWindowToggleRef.current = toggleFn;
  }, []);

  const toggleMiniWindow = useCallback(() => {
    if (miniWindowToggleRef.current) {
      miniWindowToggleRef.current();
    }
  }, []);

  // Current active mode color configuration
  const currentConfig = MODE_COLORS[mode];

  // Active theme-dependent resolved colors
  const activeColor = isDark ? currentConfig.primaryDark : currentConfig.primary;
  const activeGlow = isDark ? currentConfig.glowDark : currentConfig.glow;
  const activeContainer = isDark ? currentConfig.containerDark : currentConfig.container;
  const activeBorder = isDark ? currentConfig.borderDark : currentConfig.border;
  const activeText = isDark ? currentConfig.textDark : currentConfig.text;

  // Lock Settings During Focus: when enabled, settings and blocklist modifications are locked while a focus session is in progress
  const isSettingsLocked = useMemo(() => {
    return Boolean(
      settings.lockSettingsDuringFocus &&
      mode === "focus" &&
      (isRunning || (secondsLeft < totalSeconds && secondsLeft > 0))
    );
  }, [settings.lockSettingsDuringFocus, mode, isRunning, secondsLeft, totalSeconds]);

  // Bidirectional sync: adopt timer sessions started/paused/stopped from the extension (e.g. New Tab or Popup)
  const lastExtSyncSigRef = useRef<string>("");
  useEffect(() => {
    if (typeof window === "undefined") return;

    const applyExtensionSession = (extSession: any) => {
      const sig = extSession
        ? `${extSession.status}:${extSession.mode}:${extSession.endsAt || 0}:${extSession.secondsRemaining || 0}`
        : "null";
      if (sig === lastExtSyncSigRef.current) return;
      lastExtSyncSigRef.current = sig;

      const now = Date.now();
      const todayStr = toLocalDateString(new Date());

      if (extSession && extSession.status === "running" && extSession.endsAt && extSession.endsAt > now) {
        const targetMode: SessionMode =
          extSession.mode === "shortBreak" || extSession.mode === "longBreak" ? extSession.mode : "focus";
        const remaining = Math.max(0, Math.ceil((extSession.endsAt - now) / 1000));
        const planned = extSession.totalDuration || durationsRef.current[targetMode] || 25 * 60;
        const nextCycle = extSession.cycle || cycleRef.current || 1;

        // Avoid redundant state churn if already running with essentially the same endsAt
        if (
          isRunningRef.current &&
          modeRef.current === targetMode &&
          endsAtRef.current &&
          Math.abs(endsAtRef.current - extSession.endsAt) < 1500
        ) {
          return;
        }

        setModeState(targetMode);
        setTotalSeconds(planned);
        setSecondsLeft(remaining);
        setIsRunning(true);
        endsAtRef.current = extSession.endsAt;
        sessionIdRef.current = extSession.id || sessionIdRef.current || `sess_${now}`;
        setCycle(nextCycle);
        cycleRef.current = nextCycle;
        applyModeAttribute(targetMode);

        persistAndBroadcast({
          mode: targetMode,
          secondsLeft: remaining,
          totalSeconds: planned,
          isRunning: true,
          endsAt: extSession.endsAt,
          cycle: nextCycle,
          cycleDate: todayStr,
          sessionId: sessionIdRef.current,
        });
      } else if (extSession && extSession.status === "paused") {
        const targetMode: SessionMode =
          extSession.mode === "shortBreak" || extSession.mode === "longBreak" ? extSession.mode : "focus";
        const remaining = Math.max(0, extSession.secondsRemaining || 0);
        const planned = extSession.totalDuration || durationsRef.current[targetMode] || 25 * 60;
        const nextCycle = extSession.cycle || cycleRef.current || 1;

        if (!isRunningRef.current && modeRef.current === targetMode && Math.abs(secondsLeftRef.current - remaining) <= 1) {
          return;
        }

        setModeState(targetMode);
        setTotalSeconds(planned);
        setSecondsLeft(remaining);
        setIsRunning(false);
        endsAtRef.current = null;
        setCycle(nextCycle);
        cycleRef.current = nextCycle;
        applyModeAttribute(targetMode);

        persistAndBroadcast({
          mode: targetMode,
          secondsLeft: remaining,
          totalSeconds: planned,
          isRunning: false,
          endsAt: null,
          cycle: nextCycle,
          cycleDate: todayStr,
          sessionId: extSession.id || sessionIdRef.current,
        });
      } else if (!extSession && isRunningRef.current) {
        // Stopped externally (e.g. from New Tab or Popup)
        const targetMode = modeRef.current;
        const resetDur = durationsRef.current[targetMode] || 25 * 60;
        setIsRunning(false);
        endsAtRef.current = null;
        setSecondsLeft(resetDur);
        setTotalSeconds(resetDur);
        persistAndBroadcast({
          mode: targetMode,
          secondsLeft: resetDur,
          totalSeconds: resetDur,
          isRunning: false,
          endsAt: null,
          cycle: cycleRef.current || 1,
          cycleDate: todayStr,
          sessionId: null,
        });
      }
    };

    const handleMessage = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      if (event.data?.source === "dnd-extension" && event.data?.type === "DND_SESSION_UPDATED") {
        applyExtensionSession(event.data.session);
      }
    };

    const pullExtensionStatus = () => {
      extensionClient.checkStatus().then((status) => {
        if (status?.activeSession) {
          applyExtensionSession(status.activeSession);
        }
      }).catch(() => {});
    };

    window.addEventListener("message", handleMessage);
    window.addEventListener("dnd-extension-ready", pullExtensionStatus);
    pullExtensionStatus();

    return () => {
      window.removeEventListener("message", handleMessage);
      window.removeEventListener("dnd-extension-ready", pullExtensionStatus);
    };
  }, [persistAndBroadcast, applyModeAttribute]);

  const value = useMemo(
    () => ({
      mode,
      setMode,
      visualMode,
      resolvedVisualMode,
      setVisualMode,
      toggleVisualMode,
      secondsLeft,
      totalSeconds,
      isRunning,
      cycle,
      totalCycles,
      resetCycle,
      startTimer,
      pauseTimer,
      toggleTimer,
      resetTimer,
      skipTimer,
      formatTime,
      toggleMiniWindow,
      isMiniWindowActive,
      setIsMiniWindowActive,
      registerMiniWindow,
      activeColor,
      activeGlow,
      activeContainer,
      activeBorder,
      activeText,
      colors: currentConfig,
      allModeColors: MODE_COLORS,
      settings,
      durations,
      isSettingsLocked,
    }),
    [
      mode,
      setMode,
      visualMode,
      resolvedVisualMode,
      setVisualMode,
      toggleVisualMode,
      secondsLeft,
      totalSeconds,
      isRunning,
      cycle,
      totalCycles,
      resetCycle,
      startTimer,
      pauseTimer,
      toggleTimer,
      resetTimer,
      skipTimer,
      formatTime,
      toggleMiniWindow,
      isMiniWindowActive,
      setIsMiniWindowActive,
      registerMiniWindow,
      activeColor,
      activeGlow,
      activeContainer,
      activeBorder,
      activeText,
      currentConfig,
      settings,
      durations,
      isSettingsLocked,
    ]
  );

  return <TimerContext.Provider value={value}>{children}</TimerContext.Provider>;
}

export function useTimer() {
  const context = useContext(TimerContext);
  if (!context) {
    throw new Error("useTimer must be used within a TimerProvider");
  }
  return context;
}
