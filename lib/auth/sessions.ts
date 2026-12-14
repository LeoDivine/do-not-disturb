import { after } from "next/server";
import { prisma } from "../prisma";

/** Server-side login sessions, so a sign-in can be revoked before its token expires. */

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const LAST_SEEN_RESOLUTION_MS = 5 * 60 * 1000;

export async function createAuthSession(userId: string): Promise<string> {
	const session = await prisma.authSession.create({
		data: { userId, expiresAt: new Date(Date.now() + SESSION_TTL_MS) },
		select: { id: true },
	});
	return session.id;
}

/** True if the session exists for this user, is not revoked and has not expired. */
export async function isAuthSessionActive(sid: string, userId: string): Promise<boolean> {
	const now = new Date();
	const session = await prisma.authSession.findUnique({
		where: { id: sid },
		select: { userId: true, expiresAt: true, revokedAt: true, lastSeenAt: true },
	});
	if (!session || session.userId !== userId) return false;
	if (session.revokedAt || session.expiresAt <= now) return false;

	// Record activity at most every few minutes, after the response is sent
	// (after() keeps serverless functions alive until the write finishes)
	if (now.getTime() - session.lastSeenAt.getTime() > LAST_SEEN_RESOLUTION_MS) {
		const touch = () =>
			prisma.authSession
				.update({ where: { id: sid }, data: { lastSeenAt: now } })
				.then(() => undefined)
				.catch(() => undefined);
		try {
			after(touch);
		} catch {
			// Outside a request scope
			void touch();
		}
	}
	return true;
}

export async function revokeAuthSession(sid: string): Promise<void> {
	await prisma.authSession.updateMany({
		where: { id: sid, revokedAt: null },
		data: { revokedAt: new Date() },
	});
}

/** Signs the user out on every device. */
export async function revokeAllAuthSessions(userId: string): Promise<number> {
	const result = await prisma.authSession.updateMany({
		where: { userId, revokedAt: null },
		data: { revokedAt: new Date() },
	});
	return result.count;
}

/** Removes session rows that can no longer be used (called from the admin prune). */
export async function pruneAuthSessions(): Promise<number> {
	const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
	const result = await prisma.authSession.deleteMany({
		where: {
			OR: [{ expiresAt: { lt: new Date() } }, { revokedAt: { lt: cutoff } }],
		},
	});
	return result.count;
}
