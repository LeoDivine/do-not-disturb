import { prisma } from "../prisma";
import { sanitizeSession } from "../sync/server-sync";
import type { SyncPayload } from "../sync/sync-types";

/** Sessions may end at most this far in the future (device clock drift). */
const FUTURE_SLACK_MS = 5 * 60 * 1000;
/** Adjacent sessions may overlap by this much (rounding of start times). */
const OVERLAP_SLACK_MS = 5 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

interface Interval {
	start: number;
	end: number;
}

function overlapsAny(candidate: Interval, accepted: Interval[]): boolean {
	return accepted.some(
		(other) =>
			candidate.start < other.end - OVERLAP_SLACK_MS &&
			other.start < candidate.end - OVERLAP_SLACK_MS,
	);
}

/**
 * Validates and stores finished sessions pushed by a client. Skips sessions
 * whose start time is already stored, sessions that end in the future, and
 * focus sessions whose focused time overlaps another focus session (one
 * person can't focus twice at once, so overlaps can only be fabricated).
 * Returns how many were added.
 */
export async function storeSessions(
	userId: string,
	sessions: NonNullable<SyncPayload["sessions"]>,
): Promise<number> {
	const now = Date.now();
	const candidates = sessions
		.slice(0, 500)
		.map((s) => sanitizeSession(s, userId))
		.filter((s): s is NonNullable<typeof s> => s !== null)
		.filter((s) => s.startedAt.getTime() + s.actualDuration * 1000 <= now + FUTURE_SLACK_MS)
		.sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime());
	if (candidates.length === 0) return 0;

	const earliest = candidates[0].startedAt.getTime() - DAY_MS;
	const latest = candidates[candidates.length - 1].startedAt.getTime() + DAY_MS;

	const [sameStart, nearbyFocus] = await Promise.all([
		prisma.focusSession.findMany({
			where: { userId, startedAt: { in: candidates.map((s) => s.startedAt) } },
			select: { startedAt: true },
		}),
		prisma.focusSession.findMany({
			where: {
				userId,
				mode: "FOCUS",
				startedAt: { gte: new Date(earliest), lte: new Date(latest) },
			},
			select: { startedAt: true, actualDuration: true },
		}),
	]);

	const seen = new Set(sameStart.map((s) => s.startedAt.getTime()));
	const focusIntervals: Interval[] = nearbyFocus.map((s) => ({
		start: s.startedAt.getTime(),
		end: s.startedAt.getTime() + s.actualDuration * 1000,
	}));

	const toCreate = candidates.filter((s) => {
		const start = s.startedAt.getTime();
		if (seen.has(start)) return false;

		if (s.mode === "FOCUS") {
			const interval = { start, end: start + s.actualDuration * 1000 };
			if (overlapsAny(interval, focusIntervals)) return false;
			focusIntervals.push(interval);
		}

		seen.add(start);
		return true;
	});

	if (toCreate.length > 0) {
		await prisma.focusSession.createMany({ data: toCreate });
	}
	return toCreate.length;
}
