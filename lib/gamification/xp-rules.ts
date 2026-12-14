/**
 * Flow XP and achievement rules, shared by the browser (which shows an instant
 * preview after each session) and the server (which recomputes the stored
 * totals from synced sessions). Pure functions only: no storage, no I/O.
 * Change a rule here and both sides change together.
 */
import { ACHIEVEMENTS_CATALOG } from "./achievements-data";

/** Highest XP a single session stake may put at risk (or win). */
export const MAX_STAKE_XP = 500;

/**
 * Completion bonuses and achievements need a completed focus session of at
 * least this length, so stacks of one-minute sessions can't farm them.
 */
export const MIN_QUALIFYING_SECONDS = 10 * 60;

/** At most this many deflections per session earn shield XP or count toward shield milestones. */
export const MAX_REWARDED_DEFLECTIONS = 20;

const ACHIEVEMENT_XP = new Map(ACHIEVEMENTS_CATALOG.map((a) => [a.id, a.xpReward]));

export function achievementXp(id: string): number {
	return ACHIEVEMENT_XP.get(id) ?? 0;
}

// ---------------------------------------------------------------------------
// Level curve
// ---------------------------------------------------------------------------

/**
 * XP needed to go from `level` to the next one. Level 1 needs 300 XP; higher
 * levels scale gently (rounded to the nearest 25).
 */
export function getXpRequiredForLevel(level: number): number {
	if (level <= 1) return 300;
	const raw = 300 + Math.pow(level - 1, 1.25) * 160;
	return Math.round(raw / 25) * 25;
}

export function calculateLevelFromTotalXp(totalXp: number): {
	level: number;
	currentLevelXp: number;
	nextLevelXp: number;
	progressPercent: number;
} {
	let level = 1;
	let remainingXp = Math.max(0, totalXp);

	while (true) {
		const required = getXpRequiredForLevel(level);
		if (remainingXp < required) {
			return {
				level,
				currentLevelXp: remainingXp,
				nextLevelXp: required,
				progressPercent: Math.min(100, Math.round((remainingXp / required) * 100)),
			};
		}
		remainingXp -= required;
		level += 1;
	}
}

// ---------------------------------------------------------------------------
// Session XP
// ---------------------------------------------------------------------------

export interface SessionXpInput {
	actualSeconds: number;
	completed: boolean;
	deflections: number;
}

export interface XpLine {
	label: string;
	xp: number;
	icon: string;
}

export function isQualifyingSession(s: Pick<SessionXpInput, "actualSeconds" | "completed">): boolean {
	return s.completed && s.actualSeconds >= MIN_QUALIFYING_SECONDS;
}

export function rewardedDeflections(deflections: number): number {
	return Math.min(MAX_REWARDED_DEFLECTIONS, Math.max(0, Math.floor(deflections || 0)));
}

/**
 * XP a focus session earns before achievements and stakes:
 * - 10 XP per focused minute (at least 1 minute), for completed and stopped sessions;
 * - for qualifying sessions only: +50 target bonus, then +35 with no
 *   distractions or +15 per deflection (up to MAX_REWARDED_DEFLECTIONS),
 *   then a streak bonus of 5 XP per day (max 50) from a 3-day streak.
 */
export function sessionXpBreakdown(
	s: SessionXpInput,
	streak = 0,
): { total: number; lines: XpLine[] } {
	const lines: XpLine[] = [];
	const minutes = Math.max(1, Math.floor(Math.max(0, s.actualSeconds) / 60));
	lines.push({ label: `${minutes}m Focused Flow`, xp: minutes * 10, icon: "clock" });

	if (isQualifyingSession(s)) {
		lines.push({ label: "Target Reached Bonus", xp: 50, icon: "target" });

		const deflections = rewardedDeflections(s.deflections);
		if (deflections === 0) {
			lines.push({ label: "Serene Silence (0 Distractions)", xp: 35, icon: "sparkles" });
		} else {
			lines.push({
				label: `${deflections} Distraction${deflections > 1 ? "s" : ""} Shielded`,
				xp: deflections * 15,
				icon: "shield",
			});
		}

		if (streak >= 3) {
			lines.push({
				label: `${streak}-Day Streak Cadence`,
				xp: Math.min(50, streak * 5),
				icon: "flame",
			});
		}
	}

	return { total: lines.reduce((sum, l) => sum + l.xp, 0), lines };
}

/** Stake outcome: won (added) when completed, lost (subtracted) otherwise. */
export function stakeDelta(stakeXp: number, completed: boolean): number {
	const stake = Math.min(MAX_STAKE_XP, Math.max(0, Math.floor(stakeXp || 0)));
	return completed ? stake : -stake;
}

// ---------------------------------------------------------------------------
// Achievements
// ---------------------------------------------------------------------------

/** State right after a qualifying session, used to evaluate milestones. */
export interface AchievementContext {
	session: {
		actualSeconds: number;
		deflections: number;
		hasIntent: boolean;
		cycle: number;
		/** Hour (0–23) and weekday (0 = Sunday) the session ended, in the user's time zone. */
		hour: number;
		weekday: number;
	};
	/** Qualifying sessions so far, including this one. */
	completedCount: number;
	/** Qualifying sessions on this session's day, including this one. */
	sameDayCompletedCount: number;
	/** Rewarded deflections across all focus sessions so far. */
	totalShields: number;
	/** Focused seconds across all focus sessions so far. */
	totalFocusSeconds: number;
	streak: number;
	/** Level after this session's XP, before achievement bonuses. */
	level: number;
}

/** Ids of every achievement whose condition holds in `ctx` (already-unlocked ones included). */
export function achievementsMet(ctx: AchievementContext): string[] {
	const { session: s } = ctx;
	const shields = rewardedDeflections(s.deflections);
	const hours = ctx.totalFocusSeconds / 3600;

	const conditions: Record<string, boolean> = {
		first_spark: ctx.completedCount >= 1,
		zen_intent: s.hasIntent,
		steady_cadence: ctx.completedCount >= 10,
		deep_diver: s.actualSeconds >= 2700,
		endurance_master: s.actualSeconds >= 3600,
		iron_will: shields === 0 && s.actualSeconds >= 1500,
		sprint_veteran: ctx.completedCount >= 25,
		century_sprint: ctx.completedCount >= 100,
		daily_trio: ctx.sameDayCompletedCount >= 3,
		quad_sprint: ctx.sameDayCompletedCount >= 4 || s.cycle >= 4,
		high_output_five: ctx.sameDayCompletedCount >= 5,
		shield_initiate: ctx.totalShields >= 1,
		shield_sentinel: ctx.totalShields >= 10,
		digital_fortress: ctx.totalShields >= 25,
		impenetrable_sanctuary: ctx.totalShields >= 50,
		zen_aegis: ctx.totalShields >= 100,
		unshakable_focus: shields >= 3,
		serene_clarity: shields >= 5,
		early_bird: s.hour < 8,
		noon_oasis: s.hour >= 12 && s.hour < 14,
		night_owl: s.hour >= 22,
		weekend_warrior: s.weekday === 0 || s.weekday === 6,
		streak_3: ctx.streak >= 3,
		streak_7: ctx.streak >= 7,
		streak_14: ctx.streak >= 14,
		streak_30: ctx.streak >= 30,
		hour_power: hours >= 1,
		flow_apprentice: hours >= 5,
		flow_adept: hours >= 10,
		flow_virtuoso: hours >= 50,
		centurion: hours >= 100,
		level_5_ascendant: ctx.level >= 5,
		level_10_ascendant: ctx.level >= 10,
	};

	return Object.keys(conditions).filter((id) => conditions[id] && ACHIEVEMENT_XP.has(id));
}
