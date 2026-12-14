import crypto from "crypto";
import { prisma } from "./prisma";
import { getAuthSecret } from "./auth/secret";

const STALE_SWEEP_INTERVAL_MS = 60 * 1000;
let lastStaleSweepAt = 0;

/**
 * Live rows are deleted when a timer stops, but a closed tab never says so.
 * Sweep expired RUNNING rows and abandoned PAUSED rows at most once a minute.
 */
export async function sweepStaleLiveTimers(force = false) {
	const now = Date.now();
	if (!force && now - lastStaleSweepAt < STALE_SWEEP_INTERVAL_MS) return 0;
	lastStaleSweepAt = now;
	const result = await prisma.liveTimerSession
		.deleteMany({
			where: {
				OR: [
					{ status: "RUNNING", endsAt: { lt: new Date(now - 2 * 60 * 1000) } },
					{ status: "PAUSED", updatedAt: { lt: new Date(now - 2 * 60 * 60 * 1000) } },
				],
			},
		})
		.catch(() => ({ count: 0 }));
	return result.count;
}

// ---------------------------------------------------------------------------
// Guest live-timer tokens
// ---------------------------------------------------------------------------

function signGuestId(id: string): string {
	return crypto
		.createHmac("sha256", getAuthSecret())
		.update(`live-guest:${id}`)
		.digest("base64url")
		.slice(0, 22);
}

/**
 * A new anonymous guest id plus a signed token for it. The browser keeps the
 * token in sessionStorage only, so it is gone when the tab closes.
 */
export function issueGuestToken(): { id: string; token: string } {
	const id = crypto.randomBytes(6).toString("hex").toUpperCase();
	return { id, token: `${id}.${signGuestId(id)}` };
}

/** The guest id in a token this server issued, or null. */
export function verifyGuestToken(token: unknown): string | null {
	if (typeof token !== "string" || token.length > 64) return null;
	const [id, sig] = token.split(".");
	if (!id || !sig || !/^[0-9A-F]{12}$/.test(id)) return null;
	const expected = Buffer.from(signGuestId(id));
	const given = Buffer.from(sig);
	return given.length === expected.length && crypto.timingSafeEqual(given, expected) ? id : null;
}
