import { NextRequest, NextResponse } from "next/server";
import { prisma } from "../../../../lib/prisma";
import { getCurrentUser } from "../../../../lib/auth";
import { clampInt, cleanText, normalizeBlockedUrl } from "../../../../lib/sync/server-sync";

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json(
        { error: "Guest users save blocklist to this device only." },
        { status: 401 }
      );
    }

    const body = await req.json();
    const { url, active, deflections, icon, action } = body as {
      url: string;
      active?: boolean;
      deflections?: number;
      icon?: string;
      action?: "delete" | "upsert";
    };

    const cleanUrl = normalizeBlockedUrl(url);
    if (!cleanUrl) {
      return NextResponse.json({ error: "A valid domain is required" }, { status: 400 });
    }

    if (action === "delete") {
      // Older rows may have been stored with a "www." prefix
      await prisma.blockedWebsite.deleteMany({
        where: { userId: user.id, url: { in: [cleanUrl, `www.${cleanUrl}`] } },
      });
      return NextResponse.json({ success: true, action: "deleted" });
    }

    const safeIcon = cleanText(icon, 32);
    const safeDeflections = deflections !== undefined ? clampInt(deflections, 0, 10_000_000, 0) : undefined;
    const safeActive = typeof active === "boolean" ? active : undefined;

    const existing = await prisma.blockedWebsite.findFirst({
      where: { userId: user.id, url: cleanUrl },
    });

    if (existing) {
      const updated = await prisma.blockedWebsite.update({
        where: { id: existing.id },
        data: {
          active: safeActive ?? existing.active,
          deflections: safeDeflections ?? existing.deflections,
          icon: safeIcon || existing.icon,
        },
      });
      return NextResponse.json({ success: true, item: updated });
    }

    const created = await prisma.blockedWebsite.create({
      data: {
        userId: user.id,
        url: cleanUrl,
        active: safeActive ?? true,
        deflections: safeDeflections ?? 0,
        icon: safeIcon || "link",
      },
    });

    return NextResponse.json({ success: true, item: created });
  } catch (error) {
    console.error("Blocklist sync error:", error);
    return NextResponse.json(
      { error: "Failed to sync blocklist." },
      { status: 500 }
    );
  }
}
