import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "../../../../lib/auth";
import {
  consumeVerificationToken,
  getAppBaseUrl,
  sendVerificationEmail,
} from "../../../../lib/auth/email-verification";
import { rateLimit } from "../../../../lib/rate-limit";

/**
 * GET ?token=… — the link from the verification email. Redirects to the app
 * with ?verified=1 on success or ?verified=0 if the link is invalid or expired.
 */
export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token") || "";
  const userId = await consumeVerificationToken(token).catch((err) => {
    console.error("Email verification failed:", err);
    return null;
  });

  const base = getAppBaseUrl(req.nextUrl.origin) || req.nextUrl.origin;
  const target = new URL("/", base);
  target.searchParams.set("verified", userId ? "1" : "0");
  return NextResponse.redirect(target);
}

/**
 * POST — sends a new verification link to the signed-in user.
 */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !user.email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (user.emailVerified) {
    return NextResponse.json({ success: true, alreadyVerified: true });
  }

  const limit = await rateLimit(`verify-resend:${user.id}`, 3, 60 * 60 * 1000);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Too many emails sent. Please try again later." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
    );
  }

  const sent = await sendVerificationEmail(
    { id: user.id, email: user.email, name: user.name },
    req.nextUrl.origin
  ).catch((err) => {
    console.error("Verification email failed:", err);
    return false;
  });

  if (!sent) {
    return NextResponse.json(
      { error: "Could not send the email. Please try again later." },
      { status: 502 }
    );
  }
  return NextResponse.json({ success: true });
}
