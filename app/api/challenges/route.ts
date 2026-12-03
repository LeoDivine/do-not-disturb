import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { getCurrentUser } from "../../../lib/auth";
import prisma from "../../../lib/prisma";

export interface ChallengeRecord {
  id: string;
  challengerId: string | null;
  challengerName: string;
  betXp: number;
  status: "pending" | "accepted" | "won" | "lost";
  accepterId?: string | null;
  accepterName?: string;
  createdAt: number;
  acceptedAt?: number;
  resolvedAt?: number;
}

const PREFIX = "__challenge_";
const REF_PREFIX = "__challenge_ref_";

function makeActionType(id: string) {
  return `${PREFIX}${id}__`;
}

function makeRefActionType(id: string) {
  return `${REF_PREFIX}${id}__`;
}

function sanitizePublicChallenge(record: ChallengeRecord) {
  return {
    id: record.id,
    challengerName: record.challengerName,
    betXp: record.betXp,
    status: record.status,
    accepterName: record.accepterName,
    createdAt: record.createdAt,
    acceptedAt: record.acceptedAt,
    resolvedAt: record.resolvedAt,
  };
}

export async function GET(req: NextRequest) {
  try {
    const id = req.nextUrl.searchParams.get("id");

    if (id) {
      const row = await prisma.userShortcut.findFirst({
        where: { actionType: makeActionType(id) },
      });
      if (!row || !row.keys?.[0]) {
        return NextResponse.json({ error: "Challenge not found" }, { status: 404 });
      }
      const parsed: ChallengeRecord = JSON.parse(row.keys[0]);
      return NextResponse.json({ success: true, challenge: sanitizePublicChallenge(parsed) });
    }

    const user = await getCurrentUser().catch(() => null);
    if (!user) {
      return NextResponse.json({ success: true, challenges: [] });
    }

    const [sentRows, refRows] = await Promise.all([
      prisma.userShortcut.findMany({
        where: {
          userId: user.id,
          actionType: { startsWith: PREFIX },
          NOT: { actionType: { startsWith: REF_PREFIX } },
        },
        orderBy: { updatedAt: "desc" },
        take: 10,
      }),
      prisma.userShortcut.findMany({
        where: {
          userId: user.id,
          actionType: { startsWith: REF_PREFIX },
        },
        orderBy: { updatedAt: "desc" },
        take: 10,
      }),
    ]);

    const refActionTypes = refRows
      .map((r) => r.keys?.[0])
      .filter((id): id is string => Boolean(id))
      .map((id) => makeActionType(id));

    const acceptedRows =
      refActionTypes.length > 0
        ? await prisma.userShortcut.findMany({
            where: { actionType: { in: refActionTypes } },
          })
        : [];

    const byId = new Map<string, ReturnType<typeof sanitizePublicChallenge>>();
    for (const r of [...sentRows, ...acceptedRows]) {
      if (r.keys?.[0]) {
        try {
          const parsed: ChallengeRecord = JSON.parse(r.keys[0]);
          if (!byId.has(parsed.id)) {
            byId.set(parsed.id, sanitizePublicChallenge(parsed));
          }
        } catch {}
      }
    }

    const challenges = Array.from(byId.values())
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 10);

    return NextResponse.json({ success: true, challenges });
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

    const body = await req.json().catch(() => ({}));
    const betXp = Math.max(10, Math.min(500, Number(body.betXp) || 50));
    const challengerName =
      (typeof body.challengerName === "string" && body.challengerName.trim()) ||
      user.name ||
      "A friend";

    const id = `ch_${crypto.randomBytes(9).toString("base64url")}`;
    const record: ChallengeRecord = {
      id,
      challengerId: user.id,
      challengerName,
      betXp,
      status: "pending",
      createdAt: Date.now(),
    };

    await prisma.userShortcut.create({
      data: {
        userId: user.id,
        actionType: makeActionType(id),
        keys: [JSON.stringify(record)],
      },
    });

    return NextResponse.json({ success: true, challenge: sanitizePublicChallenge(record) });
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

    if (!id || (action !== "accept" && action !== "won" && action !== "lost")) {
      return NextResponse.json({ error: "Missing or invalid id/action" }, { status: 400 });
    }

    const row = await prisma.userShortcut.findFirst({
      where: { actionType: makeActionType(id) },
    });

    if (!row || !row.keys?.[0]) {
      return NextResponse.json({ error: "Challenge not found" }, { status: 404 });
    }

    const existing: ChallengeRecord = JSON.parse(row.keys[0]);

    if (action === "accept") {
      if (existing.challengerId && existing.challengerId === user.id) {
        return NextResponse.json(
          { error: "You cannot accept your own challenge." },
          { status: 400 }
        );
      }
      if (existing.status !== "pending") {
        return NextResponse.json(
          { error: "This challenge has already been accepted or completed." },
          { status: 409 }
        );
      }

      const updated: ChallengeRecord = {
        ...existing,
        status: "accepted",
        accepterId: user.id,
        accepterName: user.name || "Friend",
        acceptedAt: Date.now(),
      };

      await prisma.$transaction([
        prisma.userShortcut.update({
          where: { id: row.id },
          data: { keys: [JSON.stringify(updated)] },
        }),
        prisma.userShortcut.upsert({
          where: {
            userId_actionType: {
              userId: user.id,
              actionType: makeRefActionType(id),
            },
          },
          create: {
            userId: user.id,
            actionType: makeRefActionType(id),
            keys: [id],
          },
          update: {
            keys: [id],
          },
        }),
      ]);

      return NextResponse.json({
        success: true,
        persisted: true,
        challenge: sanitizePublicChallenge(updated),
      });
    }

    // action === "won" | "lost"
    if (existing.status !== "accepted") {
      return NextResponse.json(
        { error: "This challenge is not currently in progress." },
        { status: 409 }
      );
    }
    if (existing.accepterId !== user.id) {
      return NextResponse.json(
        { error: "Only the user who accepted this challenge can resolve it." },
        { status: 403 }
      );
    }

    const updated: ChallengeRecord = {
      ...existing,
      status: action,
      resolvedAt: Date.now(),
    };

    await prisma.userShortcut.update({
      where: { id: row.id },
      data: { keys: [JSON.stringify(updated)] },
    });

    return NextResponse.json({
      success: true,
      persisted: true,
      challenge: sanitizePublicChallenge(updated),
    });
  } catch (err) {
    console.error("Challenges PATCH error:", err);
    return NextResponse.json({ error: "Failed to update challenge" }, { status: 500 });
  }
}
