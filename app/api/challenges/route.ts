import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { getCurrentUser } from "../../../lib/auth";
import prisma from "../../../lib/prisma";
import { rateLimit } from "../../../lib/rate-limit";
import { resolveAcceptedChallenges } from "../../../lib/challenges/challenge-service";
import { recomputeUserProgress } from "../../../lib/gamification/server-progress";
import { storeSessions } from "../../../lib/sessions/server-sessions";
import type { Challenge } from "../../../lib/generated/prisma/client";

const CHALLENGE_ID_RE = /^ch_[A-Za-z0-9_-]{6,40}$/;

/** Public view: no user ids. Statuses stay lowercase for existing clients. */
function toPublicChallenge(c: Challenge) {
  return {
    id: c.id,
    challengerName: c.challengerName,
    betXp: c.betXp,
    status: c.status.toLowerCase() as "pending" | "accepted" | "won" | "lost",
    accepterName: c.accepterName ?? undefined,
    createdAt: c.createdAt.getTime(),
    acceptedAt: c.acceptedAt?.getTime(),
    resolvedAt: c.resolvedAt?.getTime(),
  };
}

export async function GET(req: NextRequest) {
  try {
    const id = req.nextUrl.searchParams.get("id");

    if (id) {
      const challenge = CHALLENGE_ID_RE.test(id)
        ? await prisma.challenge.findUnique({ where: { id } })
        : null;
      if (!challenge) {
        return NextResponse.json({ error: "Challenge not found" }, { status: 404 });
      }
      return NextResponse.json({ success: true, challenge: toPublicChallenge(challenge) });
    }

    const user = await getCurrentUser().catch(() => null);
    if (!user) {
      return NextResponse.json({ success: true, challenges: [] });
    }

    const challenges = await prisma.challenge.findMany({
      where: { OR: [{ challengerId: user.id }, { accepterId: user.id }] },
      orderBy: { createdAt: "desc" },
      take: 10,
    });

    return NextResponse.json({ success: true, challenges: challenges.map(toPublicChallenge) });
  } catch (err) {
    console.error("Challenges GET error:", err);
    return NextResponse.json({ error: "Failed to load challenges" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser().catch(() => null);
    if (!user?.id) {
      return NextResponse.json(
        { error: "Sign in to challenge a friend." },
        { status: 401 }
      );
    }

    const limit = await rateLimit(`challenge:create:${user.id}`, 20, 60 * 60 * 1000);
    if (!limit.ok) {
      return NextResponse.json(
        { error: "Too many challenges created. Try again later." },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
      );
    }

    const body = await req.json().catch(() => ({}));
    const betXp = Math.max(10, Math.min(500, Math.round(Number(body.betXp)) || 50));
    const challengerName =
      (typeof body.challengerName === "string" && body.challengerName.trim().slice(0, 60)) ||
      user.name ||
      "A friend";

    const challenge = await prisma.challenge.create({
      data: {
        id: `ch_${crypto.randomBytes(9).toString("base64url")}`,
        challengerId: user.id,
        challengerName,
        betXp,
      },
    });

    return NextResponse.json({ success: true, challenge: toPublicChallenge(challenge) });
  } catch (err) {
    console.error("Challenges POST error:", err);
    return NextResponse.json({ error: "Failed to create challenge" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await getCurrentUser().catch(() => null);
    if (!user?.id) {
      return NextResponse.json(
        { error: "Sign in to accept or resolve a challenge." },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const id = typeof body.id === "string" ? body.id.trim() : "";
    const action = body.action as "accept" | "won" | "lost" | undefined;

    if (!CHALLENGE_ID_RE.test(id) || (action !== "accept" && action !== "won" && action !== "lost")) {
      return NextResponse.json({ error: "Missing or invalid id/action" }, { status: 400 });
    }

    const existing = await prisma.challenge.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Challenge not found" }, { status: 404 });
    }

    if (action === "accept") {
      if (existing.challengerId === user.id) {
        return NextResponse.json(
          { error: "You cannot accept your own challenge." },
          { status: 400 }
        );
      }

      // Conditional update so two people can't accept the same challenge
      const result = await prisma.challenge.updateMany({
        where: { id, status: "PENDING" },
        data: {
          status: "ACCEPTED",
          accepterId: user.id,
          accepterName: (user.name || "Friend").slice(0, 60),
          acceptedAt: new Date(),
        },
      });
      if (result.count === 0) {
        return NextResponse.json(
          { error: "This challenge has already been accepted or completed." },
          { status: 409 }
        );
      }

      const updated = await prisma.challenge.findUniqueOrThrow({ where: { id } });
      return NextResponse.json({
        success: true,
        persisted: true,
        challenge: toPublicChallenge(updated),
      });
    }

    // "won" / "lost": the client is only signalling that its staked session
    // ended. The outcome is decided from the stored session, not from `action`.
    if (existing.accepterId !== user.id) {
      return NextResponse.json(
        { error: "Only the user who accepted this challenge can resolve it." },
        { status: 403 }
      );
    }
    if (existing.status !== "ACCEPTED") {
      return NextResponse.json({
        success: true,
        persisted: true,
        challenge: toPublicChallenge(existing),
      });
    }

    // The finished session may not have been synced yet, so accept it here
    if (body.session && typeof body.session === "object") {
      const added = await storeSessions(user.id, [body.session]);
      if (added > 0) await recomputeUserProgress(user.id);
    }
    await resolveAcceptedChallenges(user.id);

    const updated = await prisma.challenge.findUniqueOrThrow({ where: { id } });
    return NextResponse.json({
      success: true,
      persisted: true,
      // Still "accepted" if the session hasn't reached the server; the next
      // sync settles it.
      challenge: toPublicChallenge(updated),
    });
  } catch (err) {
    console.error("Challenges PATCH error:", err);
    return NextResponse.json({ error: "Failed to update challenge" }, { status: 500 });
  }
}
