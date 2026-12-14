/**
 * Server-authoritative progress: XP, level, streaks, shield totals and
 * achievements are recomputed from the focus sessions stored for a user,
 * using the same rules as the browser (lib/gamification/xp-rules.ts).
 * Nothing the client claims about its own totals or unlocks is trusted.
 */
import { prisma } from "../prisma";
import {
	achievementsMet,
	achievementXp,
	calculateLevelFromTotalXp,
	isQualifyingSession,
	rewardedDeflections,
	sessionXpBreakdown,
	stakeDelta,
} from "./xp-rules";

export { MAX_STAKE_XP } from "./xp-rules";

export function isValidTimeZone(timeZone: unknown): timeZone is string {
	if (typeof timeZone !== "string" || !timeZone || timeZone.length > 64) return false;
	try {
		new Intl.DateTimeFormat("en-US", { timeZone });
		return true;
	} catch {
		return false;
	}
}

/** "YYYY-MM-DD" for the calendar day `date` falls on in `timeZone`. */
export function dayKey(date: Date, timeZone: string): string {
	return new Intl.DateTimeFormat("en-CA", {
		timeZone,
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
	}).format(date);
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Hour (0–23) and weekday (0 = Sunday) of `date` in `timeZone`. */
export function localHourAndWeekday(date: Date, timeZone: string): { hour: number; weekday: number } {
	const parts = new Intl.DateTimeFormat("en-US", {
		timeZone,
		hour: "numeric",
		hourCycle: "h23",
		weekday: "short",
	}).formatToParts(date);
	const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0) % 24;
	const weekday = WEEKDAYS.indexOf(parts.find((p) => p.type === "weekday")?.value ?? "Sun");
	return { hour, weekday: Math.max(0, weekday) };
}

function shiftDayKey(key: string, days: number): string {
	const [y, m, d] = key.split("-").map(Number);
	const date = new Date(Date.UTC(y, m - 1, d + days));
	return date.toISOString().slice(0, 10);
}

export interface ProgressSession {
	startedAt: Date;
	completedAt?: Date | null;
	status: string;
	actualDuration: number;
	deflectionsCount: number;
	stakeXp: number;
	cycle?: number | null;
	goal?: string | null;
	intent?: string | null;
}

export interface ComputedProgress {
	totalXp: number;
	level: number;
	currentXp: number;
	nextLevelXp: number;
	currentStreak: number;
	longestStreak: number;
	totalFocusHours: number;
	totalShieldsRepelled: number;
	/** Achievement id -> when the session that earned it ended. */
	achievements: Map<string, Date>;
	/** Last day (YYYY-MM-DD, user's time zone) with a completed focus session. */
	lastActiveDay: string | null;
}

/**
 * Replays `sessions` (FOCUS mode, finished) in order. Pure; exported for tests.
 */
export function computeProgress(
	sessions: ProgressSession[],
	timeZone: string,
	now: Date = new Date(),
): ComputedProgress {
	const ordered = [...sessions].sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime());

	// Days with at least one completed focus session (same rule as getSessionStats)
	const activeDays = new Set<string>();
	for (const s of ordered) {
		if (s.status === "COMPLETED") activeDays.add(dayKey(s.startedAt, timeZone));
	}

	// Streak length ending on `key` (inclusive), memoized
	const streakCache = new Map<string, number>();
	const streakEndingOn = (key: string): number => {
		if (!activeDays.has(key)) return 0;
		const cached = streakCache.get(key);
		if (cached !== undefined) return cached;
		let length = 0;
		let cursor = key;
		while (activeDays.has(cursor)) {
			length++;
			cursor = shiftDayKey(cursor, -1);
		}
		streakCache.set(key, length);
		return length;
	};

	let totalXp = 0;
	let totalSeconds = 0;
	let totalShields = 0;
	let completedCount = 0;
	const completedPerDay = new Map<string, number>();
	const achievements = new Map<string, Date>();

	for (const s of ordered) {
		const completed = s.status === "COMPLETED";
		const actualSeconds = Math.max(0, s.actualDuration || 0);
		const day = dayKey(s.startedAt, timeZone);
		const streak = completed ? streakEndingOn(day) : 0;

		totalSeconds += actualSeconds;
		totalShields += rewardedDeflections(s.deflectionsCount);
		totalXp += sessionXpBreakdown(
			{ actualSeconds, completed, deflections: s.deflectionsCount },
			streak,
		).total;

		if (isQualifyingSession({ actualSeconds, completed })) {
			completedCount++;
			const sameDay = (completedPerDay.get(day) ?? 0) + 1;
			completedPerDay.set(day, sameDay);

			const endedAt = s.completedAt ?? new Date(s.startedAt.getTime() + actualSeconds * 1000);
			const met = achievementsMet({
				session: {
					actualSeconds,
					deflections: s.deflectionsCount,
					hasIntent: Boolean(s.goal?.trim() || s.intent?.trim()),
					cycle: s.cycle ?? 1,
					...localHourAndWeekday(endedAt, timeZone),
				},
				completedCount,
				sameDayCompletedCount: sameDay,
				totalShields,
				totalFocusSeconds: totalSeconds,
				streak,
				level: calculateLevelFromTotalXp(totalXp).level,
			});
			for (const id of met) {
				if (achievements.has(id)) continue;
				achievements.set(id, endedAt);
				totalXp += achievementXp(id);
			}
		}

		// Loss Aversion Vault: like the client, a lost stake can't take XP below zero
		const delta = stakeDelta(s.stakeXp, completed);
		if (delta !== 0) totalXp = Math.max(0, totalXp + delta);
	}

	// Current streak counts back from today, or from yesterday if today is empty
	const today = dayKey(now, timeZone);
	const start = activeDays.has(today) ? today : shiftDayKey(today, -1);
	const currentStreak = streakEndingOn(start);

	let longestStreak = 0;
	for (const key of activeDays) {
		if (!activeDays.has(shiftDayKey(key, 1))) {
			longestStreak = Math.max(longestStreak, streakEndingOn(key));
		}
	}

	const sortedDays = Array.from(activeDays).sort();
	const { level, currentLevelXp, nextLevelXp } = calculateLevelFromTotalXp(totalXp);

	return {
		totalXp,
		level,
		currentXp: currentLevelXp,
		nextLevelXp,
		currentStreak,
		longestStreak,
		totalFocusHours: Math.round((totalSeconds / 3600) * 10) / 10,
		totalShieldsRepelled: totalShields,
		achievements,
		lastActiveDay: sortedDays.length > 0 ? sortedDays[sortedDays.length - 1] : null,
	};
}

/**
 * Recomputes and stores a user's XP, level, streak, shield total and
 * achievements from their sessions. Achievements the sessions don't support
 * are removed.
 */
export async function recomputeUserProgress(userId: string): Promise<ComputedProgress> {
	const [sessions, tzPref] = await Promise.all([
		prisma.focusSession.findMany({
			where: { userId, mode: "FOCUS", status: { in: ["COMPLETED", "STOPPED"] } },
			select: {
				startedAt: true,
				completedAt: true,
				status: true,
				actualDuration: true,
				deflectionsCount: true,
				stakeXp: true,
				cycle: true,
				goal: true,
				intent: true,
			},
		}),
		prisma.userPreference.findUnique({
			where: { userId_key: { userId, key: "time_zone" } },
			select: { value: true },
		}),
	]);

	const timeZone = isValidTimeZone(tzPref?.value) ? tzPref!.value : "UTC";
	const progress = computeProgress(sessions, timeZone);
	const earnedIds = Array.from(progress.achievements.keys());

	const lastActiveDate = progress.lastActiveDay ? new Date(`${progress.lastActiveDay}T00:00:00Z`) : null;
	const gamification = {
		level: progress.level,
		currentXp: progress.currentXp,
		nextLevelXp: progress.nextLevelXp,
		totalXp: progress.totalXp,
		totalShieldsRepelled: progress.totalShieldsRepelled,
	};

	await prisma.$transaction([
		prisma.userAchievement.deleteMany({
			where: { userId, achievementId: { notIn: earnedIds } },
		}),
		prisma.userAchievement.createMany({
			data: earnedIds.map((achievementId) => ({
				userId,
				achievementId,
				unlockedAt: progress.achievements.get(achievementId)!,
			})),
			skipDuplicates: true,
		}),
		prisma.userGamification.upsert({
			where: { userId },
			create: { userId, ...gamification },
			update: gamification,
		}),
		prisma.userStreak.upsert({
			where: { userId },
			create: {
				userId,
				currentStreak: progress.currentStreak,
				longestStreak: progress.longestStreak,
				totalFocusHours: progress.totalFocusHours,
				lastActiveDate,
			},
			update: {
				currentStreak: progress.currentStreak,
				longestStreak: progress.longestStreak,
				totalFocusHours: progress.totalFocusHours,
				lastActiveDate,
			},
		}),
	]);

	return progress;
}

/**
 * A stored streak only counts while it is still alive: the last active day
 * must be today or yesterday. One extra day of slack covers time zones ahead
 * of the server.
 */
export function effectiveStreak(
	storedStreak: number,
	lastActiveDate: Date | null | undefined,
	now: Date = new Date(),
): number {
	if (!lastActiveDate || storedStreak <= 0) return 0;
	const ageDays = (now.getTime() - lastActiveDate.getTime()) / (24 * 3600 * 1000);
	return ageDays <= 3 ? storedStreak : 0;
}
