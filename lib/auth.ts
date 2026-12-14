import { cookies } from "next/headers";
import { prisma } from "./prisma";
import { auth, signIn, signOut } from "@/auth";
import crypto from "crypto";
import { hashPassword, verifyPassword } from "./auth/password";
import { getAuthSecret } from "./auth/secret";
import { createAuthSession, isAuthSessionActive, SESSION_TTL_MS } from "./auth/sessions";

export { auth, signIn, signOut };

const SESSION_COOKIE_NAME = "dnd_session_token";

export { hashPassword, verifyPassword };

const USER_SELECT = {
	id: true,
	email: true,
	name: true,
	avatarUrl: true,
	emailVerified: true,
} as const;

/**
 * Starts a server-side session and returns a signed token naming it, so the
 * login can later be revoked.
 */
export async function createToken(userId: string): Promise<string> {
	const now = Date.now();
	const sid = await createAuthSession(userId);
	const payload = Buffer.from(
		JSON.stringify({ userId, sid, issuedAt: now, expiresAt: now + SESSION_TTL_MS }),
	).toString("base64url");
	const signature = crypto
		.createHmac("sha256", getAuthSecret())
		.update(payload)
		.digest("base64url");
	return `${payload}.${signature}`;
}

/**
 * Verifies the signed token and its expiry, and returns the user and session ids.
 * Tokens issued before sessions existed carry no session id and are rejected.
 */
export function verifyToken(token: string): { userId: string; sid: string } | null {
	try {
		const [payload, signature] = token.split(".");
		if (!payload || !signature) return null;

		const expectedSignature = crypto
			.createHmac("sha256", getAuthSecret())
			.update(payload)
			.digest("base64url");

		const sigBuffer = Buffer.from(signature);
		const expBuffer = Buffer.from(expectedSignature);

		if (
			sigBuffer.length !== expBuffer.length ||
			!crypto.timingSafeEqual(sigBuffer, expBuffer)
		) {
			return null;
		}

		const data = JSON.parse(
			Buffer.from(payload, "base64url").toString("utf-8"),
		);

		if (!data || typeof data.userId !== "string" || typeof data.sid !== "string") {
			return null;
		}

		// Enforce expiration check (30 days maximum lifespan)
		if (typeof data.expiresAt === "number" && Date.now() > data.expiresAt) {
			return null;
		}

		return { userId: data.userId, sid: data.sid };
	} catch {
		return null;
	}
}

/**
 * Gets the authenticated user in Server Components / Route Handlers using Auth.js session,
 * with fallback to legacy session token if present.
 */
export async function getCurrentUser() {
	try {
		// 1. Primary: check Auth.js (NextAuth) session
		const session = await auth();
		if (session?.user?.id && session.sid) {
			if (await isAuthSessionActive(session.sid, session.user.id)) {
				const user = await prisma.user.findUnique({
					where: { id: session.user.id },
					select: USER_SELECT,
				});
				if (user) return user;
			}
		}

		// 2. Fallback: check legacy session cookie during transition
		const cookieStore = await cookies();
		const legacyToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
		if (legacyToken) {
			const claims = verifyToken(legacyToken);
			if (claims && (await isAuthSessionActive(claims.sid, claims.userId))) {
				return prisma.user.findUnique({
					where: { id: claims.userId },
					select: USER_SELECT,
				});
			}
		}

		return null;
	} catch {
		return null;
	}
}

/**
 * Checks if a given email address matches the configured SUPERADMIN_EMAIL / SUPERADMIN_EMAILS allowlist.
 */
export function isSuperAdminEmail(email?: string | null): boolean {
	if (!email) return false;
	const rawList = [
		process.env.SUPERADMIN_EMAIL || "",
		process.env.SUPERADMIN_EMAILS || "",
	]
		.filter(Boolean)
		.join(",");

	if (!rawList.trim()) return false;

	const allowedEmails = rawList
		.split(",")
		.map((e) => e.trim().toLowerCase())
		.filter(Boolean);

	return allowedEmails.includes(email.trim().toLowerCase());
}

/**
 * Ids of the server sessions behind the current request's cookies.
 */
export async function getCurrentSessionIds(): Promise<string[]> {
	const ids: string[] = [];
	try {
		const session = await auth();
		if (session?.sid) ids.push(session.sid);
	} catch {
		// no Auth.js session
	}
	const cookieStore = await cookies();
	const legacyToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
	const claims = legacyToken ? verifyToken(legacyToken) : null;
	if (claims) ids.push(claims.sid);
	return ids;
}

/**
 * Returns the authenticated user only if they are a configured Superadmin with
 * a verified email, otherwise null.
 */
export async function getSuperAdminUser() {
	const user = await getCurrentUser();
	if (!user || !user.emailVerified || !isSuperAdminEmail(user.email)) {
		return null;
	}
	return user;
}

/**
 * Sets the session cookie on the outgoing response headers.
 */
export async function setSessionCookie(token: string) {
	const cookieStore = await cookies();
	cookieStore.set(SESSION_COOKIE_NAME, token, {
		httpOnly: true,
		secure: process.env.NODE_ENV === "production",
		sameSite: "lax",
		path: "/",
		maxAge: 60 * 60 * 24 * 30, // 30 days
	});
}

/**
 * Clears both legacy and NextAuth session cookies to ensure full logout.
 */
export async function clearSessionCookie() {
	const cookieStore = await cookies();
	const cookiesToClear = [
		SESSION_COOKIE_NAME,
		"authjs.session-token",
		"__Secure-authjs.session-token",
		"next-auth.session-token",
		"__Secure-next-auth.session-token",
		"authjs.csrf-token",
		"__Host-authjs.csrf-token",
		"next-auth.csrf-token",
	];

	for (const name of cookiesToClear) {
		cookieStore.delete(name);
	}
}
