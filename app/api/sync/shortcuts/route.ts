import { NextRequest, NextResponse } from "next/server";
import { prisma } from "../../../../lib/prisma";
import { getCurrentUser } from "../../../../lib/auth";
import { sanitizeShortcuts } from "../../../../lib/sync/server-sync";

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json(
        { error: "Guest users save shortcuts to this device only." },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => null);
    // Rejects reserved "__" action types, which hold server-managed records
    const [shortcut] = sanitizeShortcuts(body ? [body] : []);
    if (!shortcut) {
      return NextResponse.json(
        { error: "A valid actionType and keys array are required." },
        { status: 400 }
      );
    }
    const { actionType, keys } = shortcut;

    const updated = await prisma.userShortcut.upsert({
      where: {
        userId_actionType: {
          userId: user.id,
          actionType,
        },
      },
      create: {
        userId: user.id,
        actionType,
        keys,
      },
      update: {
        keys,
      },
    });

    return NextResponse.json({ success: true, shortcut: updated });
  } catch (error) {
    console.error("Shortcut sync error:", error);
    return NextResponse.json(
      { error: "Failed to sync shortcut." },
      { status: 500 }
    );
  }
}
