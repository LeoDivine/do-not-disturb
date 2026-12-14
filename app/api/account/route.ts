import { NextRequest, NextResponse } from "next/server";
import { clearSessionCookie, getCurrentUser } from "../../../lib/auth";
import { deleteUserAccount } from "../../../lib/account";
import { rateLimit } from "../../../lib/rate-limit";

/**
 * Deletes the signed-in user's account and all cloud data.
 * Body: { "confirmEmail": "<the account's email>" } as a deliberate confirmation.
 */
export async function DELETE(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const limit = await rateLimit(`account-delete:${user.id}`, 5, 60 * 60 * 1000);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Too many attempts. Please try again later." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
    );
  }

  const body = await req.json().catch(() => ({}));
  const confirmEmail = typeof body?.confirmEmail === "string" ? body.confirmEmail.trim().toLowerCase() : "";
  const expected = (user.email || "").trim().toLowerCase();
  if (!expected || confirmEmail !== expected) {
    return NextResponse.json(
      { error: "Type your account email exactly to confirm." },
      { status: 400 }
    );
  }

  try {
    await deleteUserAccount(user.id);
  } catch (err) {
    console.error("Account deletion failed:", err);
    return NextResponse.json({ error: "Failed to delete your account." }, { status: 500 });
  }

  await clearSessionCookie();
  return NextResponse.json({ success: true });
}
