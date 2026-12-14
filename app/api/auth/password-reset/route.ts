import { NextRequest, NextResponse } from "next/server";
import { requestPasswordReset } from "../../../../lib/auth/password-reset";
import { getClientIp, rateLimit } from "../../../../lib/rate-limit";

/**
 * POST { email } — emails a reset link if the account exists. The response is
 * the same either way.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "A valid email address is required." }, { status: 400 });
  }

  const byIp = await rateLimit(`reset:ip:${getClientIp(req.headers)}`, 10, 60 * 60 * 1000);
  const byEmail = await rateLimit(`reset:email:${email}`, 3, 60 * 60 * 1000);
  if (!byIp.ok) {
    return NextResponse.json(
      { error: "Too many requests. Please try again later." },
      { status: 429, headers: { "Retry-After": String(byIp.retryAfterSeconds) } }
    );
  }

  // Over the per-email limit we quietly skip sending, so the reply still
  // doesn't reveal whether the account exists
  if (byEmail.ok) {
    await requestPasswordReset(email, req.nextUrl.origin).catch((err) => {
      console.error("Password reset request failed:", err);
    });
  }

  return NextResponse.json({
    success: true,
    message: "If an account exists for that email, a reset link is on its way.",
  });
}
