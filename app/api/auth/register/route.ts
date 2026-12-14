import { NextRequest, NextResponse } from "next/server";
import { prisma } from "../../../../lib/prisma";
import {
  createToken,
  hashPassword,
  setSessionCookie,
} from "../../../../lib/auth";
import { sendVerificationEmail } from "../../../../lib/auth/email-verification";
import { getClientIp, rateLimit } from "../../../../lib/rate-limit";
import { cleanText, sanitizeSettings } from "../../../../lib/sync/server-sync";
import { SyncPayload } from "../../../../lib/sync/sync-types";

/**
 * Creates a password account. Guest data from this device is not copied here:
 * after signing in, the client pushes it through POST /api/sync, which is the
 * single validated path for user data.
 */
export async function POST(req: NextRequest) {
  try {
    const limit = await rateLimit(`register:${getClientIp(req.headers)}`, 5, 60 * 60 * 1000);
    if (!limit.ok) {
      return NextResponse.json(
        { error: "Too many sign-up attempts. Please try again later." },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
      );
    }

    const body = await req.json().catch(() => null);
    const { email, password, name, initialPayload } = (body || {}) as {
      email?: unknown;
      password?: unknown;
      name?: unknown;
      initialPayload?: SyncPayload;
    };

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (typeof email !== "string" || email.length > 254 || !emailRegex.test(email.trim())) {
      return NextResponse.json(
        { error: "A valid email address is required." },
        { status: 400 }
      );
    }

    if (typeof password !== "string" || password.length < 8 || password.length > 128) {
      return NextResponse.json(
        { error: "Password must be between 8 and 128 characters." },
        { status: 400 }
      );
    }

    const normalizedEmail = email.trim().toLowerCase();

    const existing = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true },
    });

    if (existing) {
      return NextResponse.json(
        { error: "An account with this email already exists." },
        { status: 409 }
      );
    }

    const user = await prisma.user.create({
      data: {
        email: normalizedEmail,
        name: cleanText(name, 80) || normalizedEmail.split("@")[0],
        passwordHash: hashPassword(password),
        settings: {
          create: sanitizeSettings(initialPayload?.settings),
        },
        streak: {
          create: {
            currentStreak: 0,
            longestStreak: 0,
            totalFocusHours: 0,
          },
        },
      },
    });

    const token = await createToken(user.id);
    await setSessionCookie(token);

    // The account works straight away; admin rights and similar wait on the link
    const verificationSent = await sendVerificationEmail(
      { id: user.id, email: normalizedEmail, name: user.name },
      req.nextUrl.origin
    ).catch((err) => {
      console.error("Verification email failed:", err);
      return false;
    });

    return NextResponse.json({
      success: true,
      verificationSent,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        avatarUrl: user.avatarUrl,
        emailVerified: false,
      },
    });
  } catch (error) {
    console.error("Registration error:", error);
    return NextResponse.json(
      { error: "Failed to create account. Please try again." },
      { status: 500 }
    );
  }
}
