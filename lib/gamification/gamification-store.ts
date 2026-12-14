/**
 * Gamification & Flow Progression Store
 * Local-first engine for XP, Level Tiers, Zen Shields, Compassionate Streaks,
 * and Serene Focus Milestones.
 */

import {
  Achievement,
  SessionRewardSummary,
  StakeVaultState,
  UserGamificationState,
  XpBreakdownItem,
} from "./types";
import { ACHIEVEMENTS_CATALOG } from "./achievements-data";
import {
  achievementsMet,
  calculateLevelFromTotalXp,
  isQualifyingSession,
  rewardedDeflections,
  sessionXpBreakdown,
} from "./xp-rules";
import {
  getStoredSessions,
  MAX_STAKE_XP,
  SessionHistoryRecord,
  toLocalDateString,
} from "../sessions/session-store";
import { getDeflectionLogs } from "../blocking/blocklist-store";

export const GAMIFICATION_STORAGE_KEY = "dnd_gamification_v1";
export const GAMIFICATION_UPDATED_EVENT = "dnd-gamification-updated";
export const SESSION_REWARD_EVENT = "dnd-session-reward";

export const LEVEL_TITLES: { minLevel: number; title: string }[] = [
  { minLevel: 50, title: "Enlightened Ascendant" },
  { minLevel: 40, title: "Grandmaster of Flow" },
  { minLevel: 30, title: "Zen Master" },
  { minLevel: 25, title: "Flow Architect" },
  { minLevel: 20, title: "Shield Sovereign" },
  { minLevel: 15, title: "Flow Artisan" },
  { minLevel: 10, title: "Deep Diver" },
  { minLevel: 7, title: "Flow Seeker" },
  { minLevel: 5, title: "Deliberate Thinker" },
  { minLevel: 3, title: "Mindful Pacer" },
  { minLevel: 2, title: "Calm Observer" },
  { minLevel: 1, title: "Novice Focus" },
];

/**
 * Returns title corresponding to current level
 */
export function getLevelTitle(level: number): string {
  const match = LEVEL_TITLES.find((t) => level >= t.minLevel);
  return match ? match.title : "Novice Focus";
}

// The level curve and XP rules live in xp-rules.ts, shared with the server
export { getXpRequiredForLevel, calculateLevelFromTotalXp } from "./xp-rules";

/**
 * Default empty state
 */
export function getDefaultGamificationState(): UserGamificationState {
  return {
    level: 1,
    title: "Novice Focus",
    currentXp: 0,
    nextLevelXp: 300,
    totalXp: 0,
    levelProgressPercent: 0,
    streakTokens: 2, // 2 initial Compassionate Rest tokens
    totalShieldsRepelled: 0,
    unlockedAchievementIds: [],
    unlockedAchievementDates: {},
    lastActiveDate: null,
    version: 1,
  };
}

/**
 * Retrieve user gamification state from localStorage
 */
export function getStoredGamification(): UserGamificationState {
  if (typeof window === "undefined") {
    return getDefaultGamificationState();
  }

  try {
    const raw = localStorage.getItem(GAMIFICATION_STORAGE_KEY);
    if (!raw) {
      const initial = getDefaultGamificationState();
      // Sync with any existing completed sessions if first time loading
      const bootstrapped = bootstrapFromExistingHistory(initial);
      saveStoredGamification(bootstrapped);
      return bootstrapped;
    }

    const parsed: Partial<UserGamificationState> = JSON.parse(raw);
    const totalXp = typeof parsed.totalXp === "number" ? parsed.totalXp : 0;
    const { level, currentLevelXp, nextLevelXp, progressPercent } =
      calculateLevelFromTotalXp(totalXp);

    return {
      level,
      title: getLevelTitle(level),
      currentXp: currentLevelXp,
      nextLevelXp,
      totalXp,
      levelProgressPercent: progressPercent,
      streakTokens: typeof parsed.streakTokens === "number" ? parsed.streakTokens : 2,
      totalShieldsRepelled:
        typeof parsed.totalShieldsRepelled === "number" ? parsed.totalShieldsRepelled : 0,
      unlockedAchievementIds: Array.isArray(parsed.unlockedAchievementIds)
        ? parsed.unlockedAchievementIds
        : [],
      unlockedAchievementDates: parsed.unlockedAchievementDates || {},
      lastActiveDate: parsed.lastActiveDate || null,
      version: parsed.version || 1,
    };
  } catch {
    return getDefaultGamificationState();
  }
}

/**
 * Save user gamification state
 */
export function saveStoredGamification(state: UserGamificationState): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(GAMIFICATION_STORAGE_KEY, JSON.stringify(state));
    window.dispatchEvent(
      new CustomEvent(GAMIFICATION_UPDATED_EVENT, { detail: state })
    );
  } catch (err) {
    console.error("Failed to save gamification state:", err);
  }
}

/**
 * If the user already has session history in DND before gamification was introduced,
 * gracefully bootstrap their initial XP and basic achievements so they keep credit!
 */
function bootstrapFromExistingHistory(base: UserGamificationState): UserGamificationState {
  try {
    const sessions = getStoredSessions();
    if (sessions.length === 0) return base;

    let baseBonusXp = 0;
    let shieldsRepelled = 0;
    const unlockedIds = new Set<string>(base.unlockedAchievementIds);
    const dates: Record<string, string> = { ...base.unlockedAchievementDates };
    const nowIso = new Date().toISOString();

    for (const sess of sessions) {
      if (sess.mode !== "focus") continue;
      // XP: 10 per minute
      const minutes = Math.floor(sess.actualSeconds / 60);
      baseBonusXp += minutes * 10;
      if (sess.statusSuccess) {
        baseBonusXp += 50; // Completion bonus
      }
      if (sess.deflectionsCount && sess.deflectionsCount > 0) {
        shieldsRepelled += sess.deflectionsCount;
      }
    }

    const successfulCount = sessions.filter((s) => s.statusSuccess).length;
    if (successfulCount >= 1) {
      unlockedIds.add("first_spark");
      dates["first_spark"] = dates["first_spark"] || sessions[sessions.length - 1].completedAt || nowIso;
    }
    if (successfulCount >= 10) {
      unlockedIds.add("steady_cadence");
      dates["steady_cadence"] = nowIso;
    }
    if (successfulCount >= 25) {
      unlockedIds.add("sprint_veteran");
      dates["sprint_veteran"] = nowIso;
    }
    if (successfulCount >= 100) {
      unlockedIds.add("century_sprint");
      dates["century_sprint"] = nowIso;
    }
    if (shieldsRepelled >= 1) {
      unlockedIds.add("shield_initiate");
      dates["shield_initiate"] = nowIso;
    }
    if (shieldsRepelled >= 10) {
      unlockedIds.add("shield_sentinel");
      dates["shield_sentinel"] = nowIso;
    }
    if (shieldsRepelled >= 25) {
      unlockedIds.add("digital_fortress");
      dates["digital_fortress"] = nowIso;
    }
    if (shieldsRepelled >= 50) {
      unlockedIds.add("impenetrable_sanctuary");
      dates["impenetrable_sanctuary"] = nowIso;
    }
    if (shieldsRepelled >= 100) {
      unlockedIds.add("zen_aegis");
      dates["zen_aegis"] = nowIso;
    }

    const totalHours = sessions.filter((s) => s.mode === "focus").reduce((a, s) => a + s.actualSeconds, 0) / 3600;
    if (totalHours >= 1) {
      unlockedIds.add("hour_power");
      dates["hour_power"] = nowIso;
    }
    if (totalHours >= 5) {
      unlockedIds.add("flow_apprentice");
      dates["flow_apprentice"] = nowIso;
    }
    if (totalHours >= 10) {
      unlockedIds.add("flow_adept");
      dates["flow_adept"] = nowIso;
    }
    if (totalHours >= 50) {
      unlockedIds.add("flow_virtuoso");
      dates["flow_virtuoso"] = nowIso;
    }
    if (totalHours >= 100) {
      unlockedIds.add("centurion");
      dates["centurion"] = nowIso;
    }

    const { level, currentLevelXp, nextLevelXp, progressPercent } =
      calculateLevelFromTotalXp(baseBonusXp);

    return {
      ...base,
      totalXp: baseBonusXp,
      level,
      title: getLevelTitle(level),
      currentXp: currentLevelXp,
      nextLevelXp,
      levelProgressPercent: progressPercent,
      totalShieldsRepelled: shieldsRepelled,
      unlockedAchievementIds: Array.from(unlockedIds),
      unlockedAchievementDates: dates,
    };
  } catch {
    return base;
  }
}

/**
 * Returns all achievements with live user progress and unlocked status
 */
export function getAchievementsWithProgress(): Achievement[] {
  const state = getStoredGamification();
  const sessions = getStoredSessions();
  const deflections = getDeflectionLogs();

  const totalFocusSeconds = sessions
    .filter((s) => s.mode === "focus")
    .reduce((acc, s) => acc + s.actualSeconds, 0);
  const totalFocusHours = totalFocusSeconds / 3600;

  const completedCount = sessions.filter(
    (s) => s.mode === "focus" && s.statusSuccess
  ).length;

  const totalDeflectionsCount = deflections.length;

  // Calculate daily session tallies for multi-session streaks and hat-trick records
  const dailyCounts: Record<string, number> = {};
  for (const s of sessions) {
    if (s.mode === "focus" && s.statusSuccess && (s.completedAt || s.startedAt)) {
      const d = (s.completedAt || s.startedAt).split("T")[0];
      dailyCounts[d] = (dailyCounts[d] || 0) + 1;
    }
  }
  const maxDailySessions = Object.values(dailyCounts).reduce((m, c) => Math.max(m, c), 0);

  return ACHIEVEMENTS_CATALOG.map((def) => {
    const isUnlocked = state.unlockedAchievementIds.includes(def.id);
    let currentProgress = 0;

    switch (def.id) {
      case "first_spark":
        currentProgress = completedCount >= 1 ? 1 : 0;
        break;
      case "zen_intent":
        currentProgress = sessions.some(
          (s) => s.mode === "focus" && s.statusSuccess && Boolean(s.intent || s.goal || (s as any).targetIntent || (s as any).primaryAnchor)
        )
          ? 1
          : 0;
        break;
      case "steady_cadence":
        currentProgress = Math.min(10, completedCount);
        break;
      case "deep_diver":
        currentProgress = sessions.some((s) => s.mode === "focus" && s.actualSeconds >= 2700 && s.statusSuccess)
          ? 1
          : 0;
        break;
      case "endurance_master":
        currentProgress = sessions.some((s) => s.mode === "focus" && s.actualSeconds >= 3600 && s.statusSuccess)
          ? 1
          : 0;
        break;
      case "iron_will":
        currentProgress = sessions.some(
          (s) => s.mode === "focus" && s.statusSuccess && s.deflectionsCount === 0 && s.actualSeconds >= 1500
        )
          ? 1
          : 0;
        break;
      case "daily_trio":
        currentProgress = Math.min(3, maxDailySessions);
        break;
      case "high_output_five":
        currentProgress = Math.min(5, maxDailySessions);
        break;
      case "quad_sprint":
        currentProgress = Math.min(4, maxDailySessions);
        break;
      case "sprint_veteran":
        currentProgress = Math.min(def.maxProgress || 25, completedCount);
        break;
      case "century_sprint":
        currentProgress = Math.min(def.maxProgress || 100, completedCount);
        break;
      case "shield_initiate":
        currentProgress = totalDeflectionsCount >= 1 ? 1 : 0;
        break;
      case "shield_sentinel":
        currentProgress = Math.min(10, totalDeflectionsCount);
        break;
      case "digital_fortress":
        currentProgress = Math.min(def.maxProgress || 25, totalDeflectionsCount);
        break;
      case "impenetrable_sanctuary":
        currentProgress = Math.min(50, totalDeflectionsCount);
        break;
      case "zen_aegis":
        currentProgress = Math.min(def.maxProgress || 100, totalDeflectionsCount);
        break;
      case "unshakable_focus":
        currentProgress = sessions.some((s) => (s.deflectionsCount || 0) >= 3 && s.statusSuccess)
          ? 3
          : 0;
        break;
      case "serene_clarity":
        currentProgress = sessions.some((s) => (s.deflectionsCount || 0) >= 5 && s.statusSuccess)
          ? 5
          : 0;
        break;
      case "early_bird":
        currentProgress = sessions.some(
          (s) => s.mode === "focus" && s.statusSuccess && new Date(s.completedAt || s.startedAt).getHours() < 8
        )
          ? 1
          : 0;
        break;
      case "noon_oasis":
        currentProgress = sessions.some((s) => {
          const h = new Date(s.completedAt || s.startedAt).getHours();
          return s.mode === "focus" && s.statusSuccess && h >= 12 && h < 14;
        })
          ? 1
          : 0;
        break;
      case "night_owl":
        currentProgress = sessions.some(
          (s) => s.mode === "focus" && s.statusSuccess && new Date(s.completedAt || s.startedAt).getHours() >= 22
        )
          ? 1
          : 0;
        break;
      case "weekend_warrior":
        currentProgress = sessions.some((s) => {
          const d = new Date(s.completedAt || s.startedAt).getDay();
          return s.mode === "focus" && s.statusSuccess && (d === 0 || d === 6);
        })
          ? 1
          : 0;
        break;
      case "hour_power":
        currentProgress = Math.min(1, Math.round(totalFocusHours * 10) / 10);
        break;
      case "flow_apprentice":
        currentProgress = Math.min(5, Math.round(totalFocusHours * 10) / 10);
        break;
      case "flow_adept":
        currentProgress = Math.min(10, Math.round(totalFocusHours * 10) / 10);
        break;
      case "flow_virtuoso":
        currentProgress = Math.min(50, Math.round(totalFocusHours * 10) / 10);
        break;
      case "centurion":
        currentProgress = Math.min(100, Math.round(totalFocusHours * 10) / 10);
        break;
      case "level_5_ascendant":
        currentProgress = Math.min(5, state.level);
        break;
      case "level_10_ascendant":
        currentProgress = Math.min(10, state.level);
        break;
      case "streak_3":
      case "streak_7":
      case "streak_14":
      case "streak_30":
        // Evaluated during session reward evaluation
        currentProgress = isUnlocked ? (def.maxProgress || 1) : 0;
        break;
      default:
        currentProgress = isUnlocked ? (def.maxProgress || 1) : 0;
    }

    return {
      ...def,
      isUnlocked,
      unlockedAt: state.unlockedAchievementDates[def.id],
      currentProgress,
    };
  });
}

/**
 * Calculates XP and rewards for a completed focus session
 */
export function processSessionRewards(
  session: SessionHistoryRecord,
  streakCount: number = 1
): SessionRewardSummary {
  const currentState = getStoredGamification();
  const previousLevel = currentState.level;
  const previousXp = currentState.currentXp;

  // Same rules the server uses when it recomputes totals after a sync
  const sessionXp = sessionXpBreakdown(
    {
      actualSeconds: session.actualSeconds,
      completed: session.statusSuccess,
      deflections: session.deflectionsCount || 0,
    },
    streakCount
  );
  const breakdown: XpBreakdownItem[] = [...sessionXp.lines];
  let totalSessionXp = sessionXp.total;
  const deflectionsShielded = session.deflectionsCount || 0;

  // Update total XP and Level
  const newTotalXp = currentState.totalXp + totalSessionXp;
  const { level: newLevel } = calculateLevelFromTotalXp(newTotalXp);

  // Update Shields Repelled
  const newTotalShields = currentState.totalShieldsRepelled + rewardedDeflections(deflectionsShielded);

  // Check and unlock achievements (strictly on completed focus sessions)
  const newlyUnlocked: Achievement[] = [];
  const updatedUnlockedIds = new Set(currentState.unlockedAchievementIds);
  const updatedDates = { ...currentState.unlockedAchievementDates };
  const todayStr = toLocalDateString(new Date());

  if (isQualifyingSession({ actualSeconds: session.actualSeconds, completed: session.statusSuccess })) {
    // Fetch session history for milestone and achievement calculations
    const storedSessions = getStoredSessions();
    const exists = storedSessions.some((s) => s.id === session.id);
    const allSessions = exists ? storedSessions : [session, ...storedSessions];
    const focusSessions = allSessions.filter((s) => s.mode === "focus");

    const totalFocusSeconds = focusSessions.reduce((acc, s) => acc + s.actualSeconds, 0);
    const qualifying = focusSessions.filter((s) =>
      isQualifyingSession({ actualSeconds: s.actualSeconds, completed: s.statusSuccess })
    );
    const sessionDay = toLocalDateString(new Date(session.startedAt));
    const sameDayCompletedCount = qualifying.filter(
      (s) => toLocalDateString(new Date(s.startedAt)) === sessionDay
    ).length;
    const endedAt = new Date(session.completedAt || session.startedAt);

    const allAchievements = getAchievementsWithProgress();
    const nowIso = new Date().toISOString();

    for (const id of achievementsMet({
      session: {
        actualSeconds: session.actualSeconds,
        deflections: deflectionsShielded,
        hasIntent: Boolean(session.intent?.trim() || session.goal?.trim()),
        cycle: session.cycle ?? 1,
        hour: endedAt.getHours(),
        weekday: endedAt.getDay(),
      },
      completedCount: qualifying.length,
      sameDayCompletedCount,
      totalShields: newTotalShields,
      totalFocusSeconds,
      streak: streakCount,
      level: newLevel,
    })) {
      if (updatedUnlockedIds.has(id)) continue;
      updatedUnlockedIds.add(id);
      updatedDates[id] = nowIso;
      const found = allAchievements.find((a) => a.id === id);
      if (found) {
        newlyUnlocked.push({ ...found, isUnlocked: true, unlockedAt: nowIso });
      }
    }
  }

  // Calculate bonus XP from newly unlocked achievements
  let achievementBonusXp = 0;
  for (const ach of newlyUnlocked) {
    achievementBonusXp += ach.xpReward;
  }
  if (achievementBonusXp > 0) {
    breakdown.push({
      label: `Achievements (${newlyUnlocked.length} Unlocked)`,
      xp: achievementBonusXp,
      icon: "award",
    });
    totalSessionXp += achievementBonusXp;
  }

  // Recalculate level if achievement bonuses triggered a jump
  const finalTotalXp = newTotalXp + achievementBonusXp;
  const finalCalc = calculateLevelFromTotalXp(finalTotalXp);

  // Compassionate rest token accrual: earn 1 token every 5 days of streak (once per completed streak day)
  let currentTokens = currentState.streakTokens;
  if (
    session.statusSuccess &&
    streakCount > 0 &&
    streakCount % 5 === 0 &&
    currentState.lastActiveDate !== todayStr
  ) {
    currentTokens = Math.min(5, currentTokens + 1); // Cap at 5 rest tokens
  }

  const updatedState: UserGamificationState = {
    ...currentState,
    level: finalCalc.level,
    title: getLevelTitle(finalCalc.level),
    currentXp: finalCalc.currentLevelXp,
    nextLevelXp: finalCalc.nextLevelXp,
    totalXp: finalTotalXp,
    levelProgressPercent: finalCalc.progressPercent,
    streakTokens: currentTokens,
    totalShieldsRepelled: newTotalShields,
    unlockedAchievementIds: Array.from(updatedUnlockedIds),
    unlockedAchievementDates: updatedDates,
    lastActiveDate: session.statusSuccess ? todayStr : currentState.lastActiveDate,
  };

  saveStoredGamification(updatedState);

  const summary: SessionRewardSummary = {
    sessionId: session.id,
    earnedXp: totalSessionXp,
    breakdown,
    previousLevel,
    newLevel: finalCalc.level,
    leveledUp: finalCalc.level > previousLevel,
    previousXp,
    currentXp: finalCalc.currentLevelXp,
    nextLevelXp: finalCalc.nextLevelXp,
    levelTitle: getLevelTitle(finalCalc.level),
    newAchievements: newlyUnlocked,
    deflectionsShielded,
    streak: streakCount,
  };

  // Cache latest reward summary and open celebration modal only when session is completed
  if (typeof window !== "undefined" && session.statusSuccess) {
    try {
      localStorage.setItem("dnd_latest_session_reward", JSON.stringify(summary));
      window.dispatchEvent(
        new CustomEvent(SESSION_REWARD_EVENT, { detail: summary })
      );
    } catch (e) {
      console.error("Failed to dispatch session reward event:", e);
    }
  }

  return summary;
}

/**
 * Manually consume a Compassionate Rest Token to protect a streak
 */
export function consumeCompassionateRestToken(): boolean {
  const state = getStoredGamification();
  if (state.streakTokens <= 0) return false;

  const todayStr = toLocalDateString(new Date());
  saveStoredGamification({
    ...state,
    streakTokens: state.streakTokens - 1,
    lastActiveDate: todayStr,
  });
  return true;
}

// ============================================================================
// Loss Aversion Vault (Virtual XP Staking)
// ============================================================================
export const STAKE_VAULT_STORAGE_KEY = "dnd_stake_vault_v1";
export const STAKE_VAULT_UPDATED_EVENT = "dnd-stake-vault-updated";

export function getStakeVaultState(): StakeVaultState {
  if (typeof window === "undefined") {
    return { activeStakeXp: 0, totalStakeWon: 0, totalStakeLost: 0, lastOutcome: null };
  }
  try {
    const raw = localStorage.getItem(STAKE_VAULT_STORAGE_KEY);
    if (!raw) return { activeStakeXp: 0, totalStakeWon: 0, totalStakeLost: 0, lastOutcome: null };
    const parsed = JSON.parse(raw);
    return {
      activeStakeXp: typeof parsed.activeStakeXp === "number" ? Math.max(0, parsed.activeStakeXp) : 0,
      totalStakeWon: typeof parsed.totalStakeWon === "number" ? Math.max(0, parsed.totalStakeWon) : 0,
      totalStakeLost: typeof parsed.totalStakeLost === "number" ? Math.max(0, parsed.totalStakeLost) : 0,
      lastOutcome: parsed.lastOutcome || null,
    };
  } catch {
    return { activeStakeXp: 0, totalStakeWon: 0, totalStakeLost: 0, lastOutcome: null };
  }
}

function saveStakeVaultState(next: StakeVaultState): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STAKE_VAULT_STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(STAKE_VAULT_UPDATED_EVENT, { detail: next }));
  } catch {}
}

/**
 * Lock a virtual XP stake on the current/next focus session.
 */
export function setSessionStake(stakeXp: number, allowChallengeCredit = false): StakeVaultState {
  const gamification = getStoredGamification();
  const maxAllowed = Math.min(
    MAX_STAKE_XP,
    allowChallengeCredit ? Math.max(25, gamification.totalXp) : gamification.totalXp
  );
  const clamped = Math.max(0, Math.min(maxAllowed, Math.round(stakeXp)));
  const current = getStakeVaultState();
  const next: StakeVaultState = {
    ...current,
    activeStakeXp: clamped,
  };
  saveStakeVaultState(next);
  return next;
}

/**
 * Resolve an active stake when a focus session finishes (won=true) or is aborted early (won=false).
 */
export function resolveSessionStake(won: boolean, session?: SessionHistoryRecord | null): {
  resolved: boolean;
  won: boolean;
  deltaXp: number;
  vault: StakeVaultState;
} {
  const vault = getStakeVaultState();
  const stake = vault.activeStakeXp;
  if (stake <= 0) {
    return { resolved: false, won, deltaXp: 0, vault };
  }

  const gamification = getStoredGamification();
  // Match the stake recorded on the session (the server settles from that)
  const effectiveStake = Math.min(MAX_STAKE_XP, stake);
  const deltaXp = won ? effectiveStake : -effectiveStake;
  const nextTotalXp = Math.max(0, gamification.totalXp + deltaXp);
  const calc = calculateLevelFromTotalXp(nextTotalXp);

  saveStoredGamification({
    ...gamification,
    totalXp: nextTotalXp,
    level: calc.level,
    title: getLevelTitle(calc.level),
    currentXp: calc.currentLevelXp,
    nextLevelXp: calc.nextLevelXp,
    levelProgressPercent: calc.progressPercent,
  });

  const nextVault: StakeVaultState = {
    activeStakeXp: 0,
    totalStakeWon: vault.totalStakeWon + (won ? effectiveStake : 0),
    totalStakeLost: vault.totalStakeLost + (won ? 0 : effectiveStake),
    lastOutcome: {
      won,
      amount: effectiveStake,
      timestamp: Date.now(),
    },
  };
  saveStakeVaultState(nextVault);

  // Notify backend if this was a friend challenge
  if (typeof window !== "undefined") {
    try {
      const challengeId = localStorage.getItem("dnd_active_challenge_id");
      if (challengeId) {
        localStorage.removeItem("dnd_active_challenge_id");
        fetch("/api/challenges", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          // The server decides the outcome from the session itself
          body: JSON.stringify({ id: challengeId, action: won ? "won" : "lost", session }),
        }).catch(() => {});
      }
    } catch {}
  }

  return { resolved: true, won, deltaXp, vault: nextVault };
}
