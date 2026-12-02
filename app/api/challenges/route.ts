import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "../../../lib/auth";
import prisma from "../../../lib/prisma";

export interface ChallengeRecord {
  id: string;
  challengerId: string | null;
  challengerName: string;
  betXp: number;
  status: "pending" | "accepted" | "won" | "lost";
  accepterName?: string;
  createdAt: number;
  resolvedAt?: number;
}

const PREFIX = "__challenge_";

function makeActionType(id: string) {
  return `${PREFIX}${id}__`;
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
      return NextResponse.json({ success: true, challenge: parsed });
    }

    const user = await getCurrentUser().catch(() => null);
    if (!user) {
      return NextResponse.json({ success: true, challenges: [] });
    }

    const rows = await prisma.userShortcut.findMany({
      where: {
        userId: user.id,
        actionType: { startsWith: PREFIX },
      },
      orderBy: { updatedAt: "desc" },
      take: 10,
    });

    const challenges: ChallengeRecord[] = [];
    for (const r of rows) {
      if (r.keys?.[0]) {
        try {
          challenges.push(JSON.parse(r.keys[0]));
        } catch {}
      }
    }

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

    const id = `ch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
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

    return NextResponse.json({ success: true, challenge: record });
  } catch (err) {
    console.error("Challenges POST error:", err);
    return NextResponse.json({ error: "Failed to create challenge" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await getCurrentUser().catch(() => null);
    const body = await req.json().catch(() => ({}));
    const id = typeof body.id === "string" ? body.id.trim() : "";
    const action = body.action as "accept" | "won" | "lost" | undefined;

    if (!id || !action) {
      return NextResponse.json({ error: "Missing id or action" }, { status: 400 });
    }

    const row = await prisma.userShortcut.findFirst({
      where: { actionType: makeActionType(id) },
    });

    if (!row || !row.keys?.[0]) {
      return NextResponse.json({ success: true, persisted: false });
    }

    const existing: ChallengeRecord = JSON.parse(row.keys[0]);
    const updated: ChallengeRecord = {
      ...existing,
      status: action === "accept" ? "accepted" : action,
      accepterName:
        (typeof body.accepterName === "string" && body.accepterName.trim()) ||
        user?.name ||
        existing.accepterName ||
        "Friend",
      resolvedAt: action === "won" || action === "lost" ? Date.now() : existing.resolvedAt,
    };

    await prisma.userShortcut.update({
      where: { id: row.id },
      data: { keys: [JSON.stringify(updated)] },
    });

    return NextResponse.json({ success: true, persisted: true, challenge: updated });
  } catch (err) {
    console.error("Challenges PATCH error:", err);
    return NextResponse.json({ error: "Failed to update challenge" }, { status: 500 });
  }
}
