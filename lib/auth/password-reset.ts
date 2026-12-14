import crypto from "crypto";
import { prisma } from "../prisma";
import { sendEmail } from "../email/send-email";
import { escapeHtml, getAppBaseUrl, hashToken } from "./email-verification";
import { hashPassword } from "./password";
import { revokeAllAuthSessions } from "./sessions";

const TOKEN_TTL_MS = 60 * 60 * 1000; // 1 hour

/**
 * Emails a reset link if an account exists for `email`. Callers must respond
 * the same way whether or not it does, so the endpoint can't be used to find
 * out which emails are registered.
 */
export async function requestPasswordReset(email: string, requestOrigin?: string): Promise<void> {
	const user = await prisma.user.findUnique({
		where: { email },
		select: { id: true, email: true, name: true },
	});
	if (!user?.email) return;

	const baseUrl = getAppBaseUrl(requestOrigin);
	if (!baseUrl) {
		console.error("Cannot build reset link: set NEXT_PUBLIC_APP_URL or AUTH_URL.");
		return;
	}

	const token = crypto.randomBytes(32).toString("base64url");
	await prisma.$transaction([
		prisma.passwordResetToken.deleteMany({ where: { userId: user.id } }),
		prisma.passwordResetToken.create({
			data: {
				userId: user.id,
				tokenHash: hashToken(token),
				expiresAt: new Date(Date.now() + TOKEN_TTL_MS),
			},
		}),
	]);

	const link = `${baseUrl}/reset-password?token=${encodeURIComponent(token)}`;
	const greeting = user.name ? `Hi ${user.name},` : "Hi,";
	await sendEmail({
		to: user.email,
		subject: "Reset your Do Not Disturb password",
		text: `${greeting}\n\nSomeone asked to reset the password for your account. To choose a new password, open this link (valid for 1 hour):\n${link}\n\nIf it wasn't you, ignore this email; your password stays the same.`,
		html: `<p>${escapeHtml(greeting)}</p><p>Someone asked to reset the password for your Do Not Disturb account.</p><p><a href="${escapeHtml(link)}">Choose a new password</a></p><p>The link is valid for 1 hour. If it wasn't you, ignore this email; your password stays the same.</p>`,
	});
}

/**
 * Sets a new password if the token is valid. Opening the emailed link also
 * proves the address, so the email is marked verified. Every existing session
 * is signed out. Returns the account email, or null for a bad token.
 */
export async function resetPassword(token: string, newPassword: string): Promise<string | null> {
	if (!token || token.length > 200) return null;
	const tokenHash = hashToken(token);
	const record = await prisma.passwordResetToken.findUnique({
		where: { tokenHash },
		select: { userId: true, expiresAt: true, user: { select: { email: true, emailVerified: true } } },
	});
	if (!record) return null;
	if (record.expiresAt <= new Date()) {
		await prisma.passwordResetToken.deleteMany({ where: { tokenHash } });
		return null;
	}

	await prisma.$transaction([
		prisma.user.update({
			where: { id: record.userId },
			data: {
				passwordHash: hashPassword(newPassword),
				...(record.user.emailVerified ? {} : { emailVerified: new Date() }),
			},
		}),
		prisma.passwordResetToken.deleteMany({ where: { userId: record.userId } }),
		prisma.emailVerificationToken.deleteMany({ where: { userId: record.userId } }),
	]);
	await revokeAllAuthSessions(record.userId);
	return record.user.email;
}
