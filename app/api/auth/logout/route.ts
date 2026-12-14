import { NextRequest, NextResponse } from "next/server";
import {
  clearSessionCookie,
  getCurrentSessionIds,
  getCurrentUser,
} from "../../../../lib/auth";
import { revokeAllAuthSessions, revokeAuthSession } from "../../../../lib/auth/sessions";

/**
 * Signs out. Body `{ "all": true }` signs the user out on every device.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const everywhere = body?.all === true;

  try {
    if (everywhere) {
      const user = await getCurrentUser();
      if (user) await revokeAllAuthSessions(user.id);
    } else {
      for (const sid of await getCurrentSessionIds()) {
        await revokeAuthSession(sid);
      }
    }
  } catch (err) {
    // Clearing the cookies below still signs this browser out
    console.error("Failed to revoke session:", err);
  }

  await clearSessionCookie();
  return NextResponse.json({ success: true });
}
