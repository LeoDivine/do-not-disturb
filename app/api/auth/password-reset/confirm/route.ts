import { NextRequest, NextResponse } from "next/server";
import { resetPassword } from "../../../../../lib/auth/password-reset";
import { getClientIp, rateLimit } from "../../../../../lib/rate-limit";

/**
 * POST { token, password } — sets a new password from an emailed reset link.
 * All existing sessions are signed out; the client then signs in normally.
 */
export async function POST(req: NextRequest) {
  const limit = await rateLimit(`reset-confirm:${getClientIp(req.headers)}`, 10, 15 * 60 * 1000);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Too many attempts. Please try again later." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
    );
  }

  const body = await req.json().catch(() => ({}));
  const token = typeof body?.token === "string" ? body.token : "";
  const password = typeof body?.password === "string" ? body.password : "";
  if (password.length < 8 || password.length > 128) {
    return NextResponse.json(
      { error: "Password must be between 8 and 128 characters." },
      { status: 400 }
    );
  }

  const email = await resetPassword(token, password).catch((err) => {
    console.error("Password reset failed:", err);
    return null;
  });
  if (!email) {
    return NextResponse.json(
      { error: "This reset link is invalid or has expired. Request a new one." },
      { status: 400 }
    );
  }

  return NextResponse.json({ success: true, email });
}
