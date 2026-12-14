import crypto from "crypto";
import { prisma } from "../prisma";
import { sendEmail } from "../email/send-email";

const TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

export function hashToken(token: string): string {
	return crypto.createHash("sha256").update(token).digest("hex");
}

/**
 * The public origin used in emailed links. Taken from configuration rather than
 * the request's Host header, which a client controls.
 */
export function getAppBaseUrl(requestOrigin?: string): string | null {
	const configured =
		process.env.NEXT_PUBLIC_APP_URL || process.env.AUTH_URL || process.env.NEXTAUTH_URL;
	if (configured) {
		try {
			return new URL(configured).origin;
		} catch {
			// fall through
		}
	}
	if (process.env.NODE_ENV !== "production" && requestOrigin) return requestOrigin;
	return null;
}

/** Creates a fresh single-use token (replacing older ones) and emails the link. */
export async function sendVerificationEmail(
	user: { id: string; email: string; name?: string | null },
	requestOrigin?: string,
): Promise<boolean> {
	const baseUrl = getAppBaseUrl(requestOrigin);
	if (!baseUrl) {
		console.error("Cannot build verification link: set NEXT_PUBLIC_APP_URL or AUTH_URL.");
		return false;
	}

	const token = crypto.randomBytes(32).toString("base64url");
	await prisma.$transaction([
		prisma.emailVerificationToken.deleteMany({ where: { userId: user.id } }),
		prisma.emailVerificationToken.create({
			data: {
				userId: user.id,
				tokenHash: hashToken(token),
				expiresAt: new Date(Date.now() + TOKEN_TTL_MS),
			},
		}),
	]);

	const link = `${baseUrl}/api/auth/verify-email?token=${encodeURIComponent(token)}`;
	const greeting = user.name ? `Hi ${user.name},` : "Hi,";

	return sendEmail({
		to: user.email,
		subject: "Confirm your email for Do Not Disturb",
		text: `${greeting}\n\nConfirm your email address by opening this link (valid for 24 hours):\n${link}\n\nIf you didn't create an account, you can ignore this email.`,
		html: `<p>${escapeHtml(greeting)}</p><p>Confirm your email address for Do Not Disturb:</p><p><a href="${escapeHtml(link)}">Confirm email</a></p><p>The link is valid for 24 hours. If you didn't create an account, you can ignore this email.</p>`,
	});
}

/** Marks the email verified if the token is valid. Returns the user id, or null. */
export async function consumeVerificationToken(token: string): Promise<string | null> {
	if (!token || token.length > 200) return null;
	const record = await prisma.emailVerificationToken.findUnique({
		where: { tokenHash: hashToken(token) },
		select: { userId: true, expiresAt: true },
	});
	if (!record) return null;
	if (record.expiresAt <= new Date()) {
		await prisma.emailVerificationToken.deleteMany({ where: { tokenHash: hashToken(token) } });
		return null;
	}

	await prisma.$transaction([
		prisma.user.update({
			where: { id: record.userId },
			data: { emailVerified: new Date() },
		}),
		prisma.emailVerificationToken.deleteMany({ where: { userId: record.userId } }),
	]);
	return record.userId;
}

export function escapeHtml(value: string): string {
	return value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}
