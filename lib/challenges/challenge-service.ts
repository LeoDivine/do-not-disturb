import { prisma } from "../prisma";

/**
 * Settles a user's accepted challenges from their stored sessions.
 *
 * Accepting a challenge stakes its XP on the accepter's next focus session, so
 * the outcome is that session's: WON if it was completed, LOST if it ended
 * early. Clients can't report an outcome; they only push the session.
 */
export async function resolveAcceptedChallenges(userId: string): Promise<number> {
	const open = await prisma.challenge.findMany({
		where: { accepterId: userId, status: "ACCEPTED" },
		select: { id: true, acceptedAt: true },
	});
	if (open.length === 0) return 0;

	let resolved = 0;
	for (const challenge of open) {
		const since = challenge.acceptedAt ?? new Date(0);
		const session = await prisma.focusSession.findFirst({
			where: {
				userId,
				mode: "FOCUS",
				stakeXp: { gt: 0 },
				status: { in: ["COMPLETED", "STOPPED"] },
				OR: [{ completedAt: { gte: since } }, { completedAt: null, startedAt: { gte: since } }],
			},
			orderBy: { startedAt: "asc" },
			select: { status: true, completedAt: true, startedAt: true },
		});
		if (!session) continue;

		const result = await prisma.challenge.updateMany({
			// Guard against a concurrent resolution
			where: { id: challenge.id, status: "ACCEPTED" },
			data: {
				status: session.status === "COMPLETED" ? "WON" : "LOST",
				resolvedAt: session.completedAt ?? session.startedAt,
			},
		});
		resolved += result.count;
	}
	return resolved;
}
