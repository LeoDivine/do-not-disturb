import { NextRequest, NextResponse } from "next/server";
import { createToken, setSessionCookie } from "../../../../lib/auth";
import { getClientIp, rateLimit } from "../../../../lib/rate-limit";
import { findOrCreateGoogleUser } from "../../../../lib/auth/google-user";

function getGoogleClientId(): string | null {
  return process.env.GOOGLE_CLIENT_ID || process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || null;
}

/**
 * Signs in with an access token from the Google Identity Services popup.
 *
 * The token must have been issued to this app's client ID and belong to a
 * verified Google email; otherwise a token minted for any other app could be
 * replayed here. Guest data is merged afterwards by the client's sync push.
 */
export async function POST(req: NextRequest) {
  try {
    const limit = await rateLimit(`google:${getClientIp(req.headers)}`, 20, 15 * 60 * 1000);
    if (!limit.ok) {
      return NextResponse.json(
        { error: "Too many sign-in attempts. Please try again later." },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
      );
    }

    const clientId = getGoogleClientId();
    if (!clientId) {
      return NextResponse.json(
        { error: "Google sign-in is not configured." },
        { status: 503 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const accessToken = typeof body?.accessToken === "string" ? body.accessToken : "";
    if (!accessToken) {
      return NextResponse.json(
        { error: "Missing verified Google authentication credentials." },
        { status: 401 }
      );
    }

    // 1. Confirm the token was issued to this app
    const tokenInfoRes = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`,
      { cache: "no-store" }
    );
    if (!tokenInfoRes.ok) {
      return NextResponse.json(
        { error: "Failed to verify Google access token." },
        { status: 401 }
      );
    }
    const tokenInfo = await tokenInfoRes.json();
    if (tokenInfo.aud !== clientId && tokenInfo.azp !== clientId) {
      return NextResponse.json(
        { error: "Google client ID mismatch." },
        { status: 401 }
      );
    }

    // 2. Fetch the profile and require a verified email
    const profileRes = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    });
    if (!profileRes.ok) {
      return NextResponse.json(
        { error: "Failed to verify Google access token." },
        { status: 401 }
      );
    }
    const profile = await profileRes.json();
    if (typeof profile.email !== "string" || !profile.email) {
      return NextResponse.json(
        { error: "No email associated with Google account." },
        { status: 400 }
      );
    }
    if (profile.email_verified !== true) {
      return NextResponse.json(
        { error: "Your Google email address is not verified." },
        { status: 403 }
      );
    }

    // 3. Find or create the user (Google has verified the address)
    const user = await findOrCreateGoogleUser({
      email: profile.email,
      name: profile.name || profile.given_name,
      avatarUrl: profile.picture,
    });

    const token = await createToken(user.id);
    await setSessionCookie(token);

    return NextResponse.json({
      success: true,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        avatarUrl: user.avatarUrl,
      },
    });
  } catch (err) {
    console.error("Google auth error:", err);
    return NextResponse.json(
      { error: "Failed to sign in with Google." },
      { status: 500 }
    );
  }
}

/**
 * Exposes whether Google sign-in is configured, and the public client ID the
 * browser needs for the GIS popup.
 */
export async function GET() {
  const clientId = getGoogleClientId();
  return NextResponse.json({
    configured: Boolean(clientId),
    clientId,
  });
}
