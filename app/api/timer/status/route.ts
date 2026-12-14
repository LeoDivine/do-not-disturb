import { NextRequest, NextResponse } from "next/server";
import { prisma } from "../../../../lib/prisma";
import { getCurrentUser } from "../../../../lib/auth";
import { getClientIp, rateLimit } from "../../../../lib/rate-limit";
import { clampInt } from "../../../../lib/sync/server-sync";
import {
	issueGuestToken,
	sweepStaleLiveTimers,
	verifyGuestToken,
} from "../../../../lib/live-timers";

/**
 * Reports the caller's live timer so the admin dashboard can show who is
 * focusing right now. One row per signed-in user or per anonymous guest tab.
 *
 * Guests identify their row with a token this server signed (`guestToken`).
 * A guest without a valid one gets a fresh token in the response, so nobody
 * can overwrite another guest's row by guessing its id.
 */
export async function POST(req: NextRequest) {
	try {
		const body = await req.json().catch(() => null);
		if (!body || typeof body !== "object") {
			return NextResponse.json(
				{ error: "Invalid timer status payload" },
				{ status: 400 }
			);
		}

		const user = await getCurrentUser();

		const limitKey = user ? `timer:${user.id}` : `timer:ip:${getClientIp(req.headers)}`;
		const limit = await rateLimit(limitKey, 60, 60 * 1000);
		if (!limit.ok) {
			return NextResponse.json(
				{ error: "Too many timer updates." },
				{ status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
			);
		}

		void sweepStaleLiveTimers();

		let guestId: string | null = null;
		let issuedGuestToken: string | undefined;
		if (!user) {
			guestId = verifyGuestToken(body.guestToken);
			if (!guestId) {
				const issued = issueGuestToken();
				guestId = issued.id;
				issuedGuestToken = issued.token;
			}
		}

		const where = user ? { userId: user.id } : { guestCode: `#GUEST-${guestId}` };

		const action = body.action;
		const isRunning = body.isRunning === true;
		const plannedSeconds = clampInt(body.plannedSeconds, 1, 24 * 3600, 1500);
		const remainingSeconds = clampInt(body.remainingSeconds, 0, plannedSeconds, plannedSeconds);

		// Reset, skipped, completed, or not started yet: no live row
		if (action === "stop" || (!isRunning && remainingSeconds >= plannedSeconds && action !== "pause")) {
			await prisma.liveTimerSession.deleteMany({ where });
			return NextResponse.json({ ok: true, synced: true, active: false, guestToken: issuedGuestToken });
		}

		const mode =
			body.mode === "shortBreak" ? "SHORT_BREAK" : body.mode === "longBreak" ? "LONG_BREAK" : "FOCUS";
		const elapsed = plannedSeconds - remainingSeconds;
		const now = Date.now();

		// Ignore client end times that disagree wildly with the remaining time
		const clientEndsAt = typeof body.endsAt === "number" ? body.endsAt : null;
		const expectedEndsAt = now + remainingSeconds * 1000;
		const endsAt = isRunning
			? new Date(
					clientEndsAt !== null && Math.abs(clientEndsAt - expectedEndsAt) < 5 * 60 * 1000
						? clientEndsAt
						: expectedEndsAt
				)
			: null;

		const data = {
			mode: mode as "FOCUS" | "SHORT_BREAK" | "LONG_BREAK",
			status: (isRunning ? "RUNNING" : "PAUSED") as "RUNNING" | "PAUSED",
			plannedDuration: plannedSeconds,
			remainingDuration: remainingSeconds,
			endsAt,
			pausedAt: isRunning ? null : new Date(now),
			cycle: clampInt(body.cycle, 1, 100, 1),
			totalCycles: clampInt(body.totalCycles, 1, 100, 4),
			hasAnchor: body.hasAnchor === true,
			deflectionsCount: clampInt(body.deflectionsCount, 0, 10_000, 0),
		};

		await prisma.liveTimerSession.upsert({
			where,
			create: {
				...where,
				...data,
				startedAt: new Date(now - elapsed * 1000),
			},
			update: data,
		});

		return NextResponse.json({ ok: true, synced: true, active: true, guestToken: issuedGuestToken });
	} catch (error) {
		console.error("Failed to update live timer status:", error);
		return NextResponse.json(
			{ error: "Failed to update timer status" },
			{ status: 500 }
		);
	}
}
